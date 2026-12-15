const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const { GoogleGenAI } = require('@google/genai');
const { pool } = require('../db');
const { requireAdmin, requirePermission } = require('../middleware/auth');

const router = express.Router();

const SPARKLY_MAX_IMAGES = 5;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const uploadImages = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: SPARKLY_MAX_IMAGES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      const err = new Error('Only image files (JPG, PNG, WEBP, GIF) can be uploaded in Sparkly.');
      err.statusCode = 400;
      cb(err);
    }
  },
});

const SIGNING_SECRET = process.env.JWT_SECRET || 'dev_insecure_change_me_in_production';

function signAttachmentToken(attachmentId, learnerId) {
  const payload = `${attachmentId}:${learnerId}`;
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex').slice(0, 32);
  return `${learnerId}.${sig}`;
}

function verifyAttachmentToken(attachmentId, token) {
  if (!token || !String(token).includes('.')) return null;
  const [learnerStr, sig] = String(token).split('.');
  const learnerId = Number(learnerStr);
  if (!Number.isInteger(learnerId) || learnerId <= 0 || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${attachmentId}:${learnerId}`)
    .digest('hex')
    .slice(0, 32);
  if (sig.length !== expected.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    return learnerId;
  } catch {
    return null;
  }
}

function isAiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

function getAiClient() {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
}

async function getSparklySettings() {
  const { rows } = await pool.query(
    `SELECT key, value FROM app_settings WHERE key IN ('sparkly_enabled', 'sparkly_daily_limit', 'sparkly_model_id')`
  );
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    enabled: map.sparkly_enabled !== 'false',
    daily_limit: Math.max(1, Number(map.sparkly_daily_limit || 20) || 20),
    model_id: String(map.sparkly_model_id || '').trim(),
  };
}

async function resolveSparklyModel(settingsModelId) {
  if (settingsModelId) return settingsModelId;
  const { rows } = await pool.query(
    `SELECT model_id, is_default FROM ai_models ORDER BY is_default DESC, id ASC`
  );
  const flash = rows.find((m) => m.model_id.toLowerCase().includes('flash'));
  if (flash) return flash.model_id;
  return rows[0]?.model_id || 'gemini-3.8-flash';
}

async function requireLearner(req, res, next) {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) return res.status(401).json({ error: 'Please sign in first.' });
    const { rows } = await pool.query(
      `SELECT id, name, username, current_streak, best_streak, sparkly_status, sparkly_request_note, sparkly_requested_at, sparkly_daily_limit
       FROM learners WHERE session_token = $1`,
      [String(token).trim()]
    );
    if (rows.length === 0) return res.status(401).json({ error: 'Invalid session. Please sign in again.' });
    req.learner = rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

async function getLearnerUsedToday(learnerId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS cnt
     FROM sparkly_messages m
     JOIN sparkly_chats c ON c.id = m.chat_id
     WHERE c.learner_id = $1
       AND m.role = 'user'
       AND m.created_at >= CURRENT_DATE`,
    [learnerId]
  );
  return Number(rows[0]?.cnt || 0);
}

async function buildLearnerProgressContext(learner) {
  const [overallRes, weakUnitsRes, weakTopicsRes, recentTestsRes, bankCatalogRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total_answered,
              COUNT(*) FILTER (WHERE is_correct)::int AS total_correct
       FROM learner_answers WHERE learner_id = $1`,
      [learner.id]
    ),
    pool.query(
      `SELECT m.book, m.unit,
              COUNT(*)::int AS attempts,
              ROUND(100.0 * COUNT(*) FILTER (WHERE a.is_correct) / NULLIF(COUNT(*), 0))::int AS accuracy
       FROM learner_answers a
       JOIN mcqs m ON m.id = a.mcq_id
       WHERE a.learner_id = $1 AND m.unit <> ''
       GROUP BY m.book, m.unit
       HAVING COUNT(*) >= 2
       ORDER BY accuracy ASC, attempts DESC
       LIMIT 5`,
      [learner.id]
    ),
    pool.query(
      `SELECT m.book, m.unit_topic,
              COUNT(*)::int AS attempts,
              ROUND(100.0 * COUNT(*) FILTER (WHERE a.is_correct) / NULLIF(COUNT(*), 0))::int AS accuracy
       FROM learner_answers a
       JOIN mcqs m ON m.id = a.mcq_id
       WHERE a.learner_id = $1 AND m.unit_topic <> ''
       GROUP BY m.book, m.unit_topic
       HAVING COUNT(*) >= 2
       ORDER BY accuracy ASC, attempts DESC
       LIMIT 5`,
      [learner.id]
    ),
    pool.query(
      `SELECT mode, total_questions, correct_count, COALESCE(ROUND(100.0 * correct_count / NULLIF(total_questions, 0))::int, 0) AS score_percent, created_at
       FROM test_sessions
       WHERE learner_id = $1 AND completed_at IS NOT NULL
       ORDER BY completed_at DESC
       LIMIT 5`,
      [learner.id]
    ),
    pool.query(
      `SELECT book, unit, COUNT(*)::int AS mcq_count
       FROM mcqs
       WHERE status = 'published' AND book <> ''
       GROUP BY book, unit
       ORDER BY mcq_count DESC
       LIMIT 15`
    ),
  ]);

  const totalAnswered = Number(overallRes.rows[0]?.total_answered || 0);
  const totalCorrect = Number(overallRes.rows[0]?.total_correct || 0);
  const overallAccuracy = totalAnswered > 0 ? Math.round((totalCorrect * 100) / totalAnswered) : 0;
  const weakUnits = weakUnitsRes.rows;
  const weakTopics = weakTopicsRes.rows;
  const recentTests = recentTestsRes.rows;
  const catalog = bankCatalogRes.rows;

  // Build 3 dynamic startup suggestions tailored to this learner's actual progress
  const suggestions = [];
  if (weakTopics.length > 0) {
    const wt = weakTopics[0];
    suggestions.push({
      title: `Fix my weakest topic`,
      prompt: `My accuracy in "${wt.unit_topic}" (${wt.book}) is ${wt.accuracy}%. Explain the core concepts simply and give me 3 quick check questions to master it.`,
    });
  } else if (catalog.length > 0) {
    const topBook = catalog[0];
    suggestions.push({
      title: `Start with ${topBook.book}`,
      prompt: `Give me a quick overview of what to focus on first in ${topBook.book}${topBook.unit ? ` (${topBook.unit})` : ''} and suggest a 15-minute study plan.`,
    });
  } else {
    suggestions.push({
      title: 'Build a study plan',
      prompt: 'Help me build a focused 20-minute daily MCQ study routine to improve my accuracy.',
    });
  }

  if (weakUnits.length > 0) {
    const wu = weakUnits[0];
    suggestions.push({
      title: `Review ${wu.unit}`,
      prompt: `Based on my QuizSpark progress, I am scoring ${wu.accuracy}% in ${wu.unit} (${wu.book}). What should I revise first and which topics should I practice next?`,
    });
  } else {
    suggestions.push({
      title: 'Suggest what to practice',
      prompt: 'Look at my QuizSpark progress and the available books in the question bank, and recommend what I should practice today.',
    });
  }

  if (totalAnswered > 0) {
    suggestions.push({
      title: 'Analyze my progress',
      prompt: 'Summarize my QuizSpark strengths, weak areas, and give me 3 concrete steps to boost my next test score.',
    });
  } else {
    suggestions.push({
      title: 'Explain a tricky question',
      prompt: 'I want to understand a concept or MCQ I got stuck on — walk me through how to break down tricky multiple-choice questions.',
    });
  }

  const lines = [
    `Student: ${learner.name} (@${learner.username})`,
    `Overall QuizSpark stats: ${totalAnswered} MCQs answered, ${overallAccuracy}% accuracy, current streak ${learner.current_streak || 0}, best streak ${learner.best_streak || 0}.`,
  ];
  if (weakUnits.length > 0) {
    lines.push(
      `Lowest-accuracy units: ${weakUnits.map((u) => `${u.book} / ${u.unit} (${u.accuracy}% over ${u.attempts} Qs)`).join('; ')}.`
    );
  }
  if (weakTopics.length > 0) {
    lines.push(
      `Lowest-accuracy topics: ${weakTopics.map((t) => `${t.unit_topic} in ${t.book} (${t.accuracy}% over ${t.attempts} Qs)`).join('; ')}.`
    );
  }
  if (recentTests.length > 0) {
    lines.push(
      `Recent completed sessions: ${recentTests.map((t) => `${t.mode} ${t.score_percent}% (${t.correct_count}/${t.total_questions})`).join(', ')}.`
    );
  }
  if (catalog.length > 0) {
    lines.push(
      `Available QuizSpark question bank books/units you can recommend: ${catalog.map((c) => `${c.book}${c.unit ? ` — ${c.unit}` : ''} (${c.mcq_count} MCQs)`).join('; ')}.`
    );
  }

  return {
    summaryText: lines.join('\n'),
    suggestions: suggestions.slice(0, 3),
    stats: {
      total_answered: totalAnswered,
      overall_accuracy: overallAccuracy,
      current_streak: learner.current_streak || 0,
    },
  };
}

// ============================================================================
// PUBLIC SIGNED ATTACHMENT ENDPOINT (verified via HMAC token)
// ============================================================================
router.get('/attachments/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const learnerId = verifyAttachmentToken(id, req.query.token);
    if (!learnerId) return res.status(403).json({ error: 'Invalid or expired attachment token.' });

    const { rows } = await pool.query(
      `SELECT a.mime_type, a.file_name, a.data
       FROM sparkly_attachments a
       JOIN sparkly_chats c ON c.id = a.chat_id
       WHERE a.id = $1 AND c.learner_id = $2`,
      [id, learnerId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Attachment not found.' });

    res.setHeader('Content-Type', rows[0].mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(rows[0].data);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// STUDENT ENDPOINTS (requireLearner)
// ============================================================================

// GET /api/sparkly/status
router.get('/status', requireLearner, async (req, res, next) => {
  try {
    const settings = await getSparklySettings();
    const dailyLimit = Number(req.learner.sparkly_daily_limit || settings.daily_limit);
    const usedToday = await getLearnerUsedToday(req.learner.id);
    const progress = await buildLearnerProgressContext(req.learner);

    res.json({
      configured: isAiConfigured(),
      enabled: settings.enabled,
      access_status: req.learner.sparkly_status || 'none',
      request_note: req.learner.sparkly_request_note || '',
      requested_at: req.learner.sparkly_requested_at || null,
      daily_limit: dailyLimit,
      used_today: usedToday,
      remaining_today: Math.max(0, dailyLimit - usedToday),
      max_images: SPARKLY_MAX_IMAGES,
      suggestions: progress.suggestions,
      stats: progress.stats,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/sparkly/request — Learner requests access to Sparkly
router.post('/request', requireLearner, async (req, res, next) => {
  try {
    if (req.learner.sparkly_status === 'approved') {
      return res.json({ access_status: 'approved', message: 'You already have Sparkly access.' });
    }
    const note = String(req.body?.note || '').trim().slice(0, 500);
    await pool.query(
      `UPDATE learners
       SET sparkly_status = 'pending', sparkly_request_note = $1, sparkly_requested_at = NOW()
       WHERE id = $2`,
      [note, req.learner.id]
    );
    res.json({ access_status: 'pending', message: 'Your request for Sparkly access has been sent to the Admin.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/sparkly/chats
router.get('/chats', requireLearner, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, model_id, created_at, updated_at
       FROM sparkly_chats
       WHERE learner_id = $1
       ORDER BY updated_at DESC
       LIMIT 100`,
      [req.learner.id]
    );
    res.json({ chats: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/sparkly/chats/:id
router.get('/chats/:id', requireLearner, async (req, res, next) => {
  try {
    const chatId = Number(req.params.id);
    const chatRes = await pool.query(
      `SELECT id, title, model_id, created_at, updated_at
       FROM sparkly_chats WHERE id = $1 AND learner_id = $2`,
      [chatId, req.learner.id]
    );
    if (chatRes.rows.length === 0) return res.status(404).json({ error: 'Chat not found.' });

    const [msgRes, attRes] = await Promise.all([
      pool.query(
        `SELECT id, role, content, model_id, input_tokens, output_tokens, total_tokens, created_at
         FROM sparkly_messages WHERE chat_id = $1 ORDER BY id ASC`,
        [chatId]
      ),
      pool.query(
        `SELECT id, message_id, file_name, mime_type, size_bytes
         FROM sparkly_attachments WHERE chat_id = $1 ORDER BY id ASC`,
        [chatId]
      ),
    ]);

    const attByMsg = new Map();
    for (const a of attRes.rows) {
      if (!attByMsg.has(a.message_id)) attByMsg.set(a.message_id, []);
      attByMsg.get(a.message_id).push({
        id: a.id,
        file_name: a.file_name,
        mime_type: a.mime_type,
        size_bytes: a.size_bytes,
        url: `/api/sparkly/attachments/${a.id}?token=${encodeURIComponent(signAttachmentToken(a.id, req.learner.id))}`,
      });
    }

    const messages = msgRes.rows.map((m) => ({
      ...m,
      attachments: attByMsg.get(m.id) || [],
    }));

    res.json({ chat: chatRes.rows[0], messages });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/sparkly/chats/:id
router.delete('/chats/:id', requireLearner, async (req, res, next) => {
  try {
    const chatId = Number(req.params.id);
    await pool.query('DELETE FROM sparkly_chats WHERE id = $1 AND learner_id = $2', [chatId, req.learner.id]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/sparkly/chat/stream — Streaming student chat with up to 5 images + progress awareness
router.post('/chat/stream', requireLearner, uploadImages.array('files', SPARKLY_MAX_IMAGES), async (req, res) => {
  if (!isAiConfigured()) {
    return res.status(400).json({ error: 'AI is not configured on the server right now.' });
  }

  let aborted = false;
  res.on('close', () => {
    if (!res.writableEnded) aborted = true;
  });

  const sendEvent = (payload) => {
    if (!aborted && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const settings = await getSparklySettings();
    if (!settings.enabled) {
      return res.status(403).json({ error: 'Sparkly is currently paused by the administrator.' });
    }
    if (req.learner.sparkly_status !== 'approved') {
      return res.status(403).json({ error: 'Sparkly access has not been approved for your account yet.' });
    }

    const dailyLimit = Number(req.learner.sparkly_daily_limit || settings.daily_limit);
    const usedToday = await getLearnerUsedToday(req.learner.id);
    if (usedToday >= dailyLimit) {
      return res.status(429).json({
        error: `You have reached your daily limit of ${dailyLimit} Sparkly messages. Try again tomorrow!`,
      });
    }

    const message = String(req.body?.message || '').trim();
    const files = Array.isArray(req.files) ? req.files : [];
    if (!message && files.length === 0) {
      return res.status(400).json({ error: 'Enter a message or attach up to 5 images.' });
    }
    if (files.length > SPARKLY_MAX_IMAGES) {
      return res.status(400).json({ error: `You can upload at most ${SPARKLY_MAX_IMAGES} images per message.` });
    }

    const selectedModel = await resolveSparklyModel(settings.model_id);
    let chatId = req.body?.chat_id ? Number(req.body.chat_id) : null;

    if (chatId) {
      const check = await pool.query('SELECT id FROM sparkly_chats WHERE id = $1 AND learner_id = $2', [
        chatId,
        req.learner.id,
      ]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Chat not found.' });
    } else {
      const titleSource = message || files[0]?.originalname || 'New Chat';
      const title = titleSource.replace(/\s+/g, ' ').trim().slice(0, 80) || 'New Chat';
      const ins = await pool.query(
        `INSERT INTO sparkly_chats (learner_id, title, model_id)
         VALUES ($1, $2, $3) RETURNING id`,
        [req.learner.id, title, selectedModel]
      );
      chatId = ins.rows[0].id;
    }

    // Load last 40 turns of in-chat history
    const prevMsgsRes = await pool.query(
      `SELECT role, content
       FROM sparkly_messages
       WHERE chat_id = $1 AND TRIM(content) <> ''
       ORDER BY id DESC
       LIMIT 40`,
      [chatId]
    );
    const history = [];
    for (const turn of prevMsgsRes.rows.reverse()) {
      const last = history[history.length - 1];
      if (last && last.role === turn.role) {
        last.parts[0].text += `\n\n${turn.content}`;
      } else {
        history.push({ role: turn.role, parts: [{ text: turn.content }] });
      }
    }
    if (history.length > 0 && history[history.length - 1].role === 'user') {
      history.push({ role: 'model', parts: [{ text: '(Previous response was stopped.)' }] });
    }

    // Save user message & persistent image attachments
    const userMsgRes = await pool.query(
      `INSERT INTO sparkly_messages (chat_id, role, content, model_id)
       VALUES ($1, 'user', $2, $3) RETURNING id`,
      [chatId, message || (files.length > 0 ? '[Image attached]' : ''), selectedModel]
    );
    const userMsgId = userMsgRes.rows[0].id;

    const savedAttachments = [];
    const currentUserParts = [];
    for (const f of files) {
      const attIns = await pool.query(
        `INSERT INTO sparkly_attachments (chat_id, message_id, file_name, mime_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [chatId, userMsgId, f.originalname || 'image.jpg', f.mimetype, f.size || f.buffer.length, f.buffer]
      );
      const attId = attIns.rows[0].id;
      savedAttachments.push({
        id: attId,
        file_name: f.originalname || 'image.jpg',
        mime_type: f.mimetype,
        size_bytes: f.size || f.buffer.length,
        url: `/api/sparkly/attachments/${attId}?token=${encodeURIComponent(signAttachmentToken(attId, req.learner.id))}`,
      });
      currentUserParts.push({
        inlineData: {
          mimeType: f.mimetype,
          data: f.buffer.toString('base64'),
        },
      });
    }
    if (message) {
      currentUserParts.push({ text: message });
    } else if (files.length > 0) {
      currentUserParts.push({ text: 'Please analyze the attached image(s) and explain clearly.' });
    }

    const progress = await buildLearnerProgressContext(req.learner);
    const systemInstruction = `You are Sparkly, a friendly, sharp personal study tutor inside QuizSpark.
You have access to this student's real QuizSpark study progress below — use it naturally when they ask about their performance, weak areas, or what to practice next, and suggest specific books/units from the available Question Bank when helpful.
Format answers clearly using Markdown and LaTeX math ($...$ / $$...$$) when needed. Keep explanations concise, encouraging, and easy to study from.

STUDENT PROGRESS SNAPSHOT:
${progress.summaryText}`;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sendEvent({
      type: 'meta',
      chat_id: chatId,
      model: selectedModel,
      user_attachments: savedAttachments,
      remaining_today: Math.max(0, dailyLimit - (usedToday + 1)),
    });

    const ai = getAiClient();
    const contents = [...history, { role: 'user', parts: currentUserParts }];

    let fullText = '';
    let usageMeta = {};
    const stream = await ai.models.generateContentStream({
      model: selectedModel,
      contents,
      config: { systemInstruction },
    });

    for await (const chunk of stream) {
      if (aborted) break;
      const piece = chunk.text || '';
      if (piece) {
        fullText += piece;
        sendEvent({ type: 'delta', text: piece });
      }
      if (chunk.usageMetadata) usageMeta = chunk.usageMetadata;
    }

    if (aborted) {
      if (!res.writableEnded) res.end();
      return;
    }

    const finalReply = fullText.trim() || '(No response text returned)';
    const inputTokens = Number(usageMeta.promptTokenCount || 0);
    const outputTokens = Number(usageMeta.candidatesTokenCount || 0);
    const totalTokens = Number(usageMeta.totalTokenCount || inputTokens + outputTokens);

    await pool.query(
      `INSERT INTO sparkly_messages (chat_id, role, content, model_id, input_tokens, output_tokens, total_tokens)
       VALUES ($1, 'model', $2, $3, $4, $5, $6)`,
      [chatId, finalReply, selectedModel, inputTokens, outputTokens, totalTokens]
    );
    await pool.query('UPDATE sparkly_chats SET model_id = $1, updated_at = NOW() WHERE id = $2', [
      selectedModel,
      chatId,
    ]);

    sendEvent({
      type: 'done',
      chat_id: chatId,
      model: selectedModel,
      reply: finalReply,
      remaining_today: Math.max(0, dailyLimit - (usedToday + 1)),
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens },
    });
    res.end();
  } catch (err) {
    const msg = err?.message || 'Sparkly request failed.';
    if (!res.headersSent) {
      const status = err?.status || err?.statusCode || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({ error: msg });
    }
    sendEvent({ type: 'error', error: msg });
    if (!res.writableEnded) res.end();
  }
});

// ============================================================================
// ADMIN SPARKLY CONTROL PORTAL ENDPOINTS (requireAdmin + can_view_data)
// ============================================================================

// GET /api/sparkly/admin/badge-counts — Pending counts for User Requests & Sparkly Portal red badges
router.get('/admin/badge-counts', requireAdmin, requirePermission('can_view_data'), async (_req, res, next) => {
  try {
    const [supRes, spkRes] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS cnt FROM support_requests WHERE status = 'pending'`),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM learners WHERE sparkly_status = 'pending'`),
    ]);
    res.json({
      pending_support_requests: Number(supRes.rows[0]?.cnt || 0),
      pending_sparkly_requests: Number(spkRes.rows[0]?.cnt || 0),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/sparkly/admin/overview
router.get('/admin/overview', requireAdmin, requirePermission('can_view_data'), async (_req, res, next) => {
  try {
    const [settings, modelsRes, learnersRes] = await Promise.all([
      getSparklySettings(),
      pool.query('SELECT id, model_id, display_name, is_default FROM ai_models ORDER BY is_default DESC, id ASC'),
      pool.query(
        `SELECT l.id, l.name, l.username, l.sparkly_status, l.sparkly_request_note, l.sparkly_requested_at,
                l.sparkly_daily_limit, l.created_at,
                (SELECT COUNT(*)::int FROM sparkly_messages m JOIN sparkly_chats c ON c.id = m.chat_id
                 WHERE c.learner_id = l.id AND m.role = 'user' AND m.created_at >= CURRENT_DATE) AS used_today,
                (SELECT COUNT(*)::int FROM sparkly_messages m JOIN sparkly_chats c ON c.id = m.chat_id
                 WHERE c.learner_id = l.id AND m.role = 'user') AS total_messages,
                (SELECT COALESCE(SUM(m.total_tokens), 0)::bigint FROM sparkly_messages m JOIN sparkly_chats c ON c.id = m.chat_id
                 WHERE c.learner_id = l.id) AS total_tokens
         FROM learners l
         ORDER BY
           CASE l.sparkly_status WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 WHEN 'revoked' THEN 3 ELSE 4 END,
           l.sparkly_requested_at DESC NULLS LAST,
           l.created_at DESC
         LIMIT 300`
      ),
    ]);

    res.json({
      configured: isAiConfigured(),
      settings,
      models: modelsRes.rows,
      learners: learnersRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/sparkly/admin/settings
router.patch('/admin/settings', requireAdmin, requirePermission('can_view_data'), async (req, res, next) => {
  try {
    const { enabled, daily_limit, model_id } = req.body || {};
    if (enabled !== undefined) {
      await pool.query(
        `INSERT INTO app_settings (key, value) VALUES ('sparkly_enabled', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [enabled ? 'true' : 'false']
      );
    }
    if (daily_limit !== undefined) {
      const n = Math.max(1, Math.min(500, Number(daily_limit) || 20));
      await pool.query(
        `INSERT INTO app_settings (key, value) VALUES ('sparkly_daily_limit', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [String(n)]
      );
    }
    if (model_id !== undefined) {
      await pool.query(
        `INSERT INTO app_settings (key, value) VALUES ('sparkly_model_id', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [String(model_id || '').trim().slice(0, 120)]
      );
    }

    const updated = await getSparklySettings();
    res.json({ settings: updated });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/sparkly/admin/learners/:learnerId
router.patch('/admin/learners/:learnerId', requireAdmin, requirePermission('can_view_data'), async (req, res, next) => {
  try {
    const learnerId = Number(req.params.learnerId);
    const { sparkly_status, sparkly_daily_limit } = req.body || {};

    const validStatuses = ['none', 'pending', 'approved', 'revoked'];
    const updates = [];
    const params = [];

    if (sparkly_status !== undefined) {
      if (!validStatuses.includes(sparkly_status)) {
        return res.status(400).json({ error: 'Invalid Sparkly status.' });
      }
      params.push(sparkly_status);
      updates.push(`sparkly_status = $${params.length}`);
    }

    if (sparkly_daily_limit !== undefined) {
      const lim =
        sparkly_daily_limit === null || sparkly_daily_limit === ''
          ? null
          : Math.max(1, Math.min(500, Number(sparkly_daily_limit) || 20));
      params.push(lim);
      updates.push(`sparkly_daily_limit = $${params.length}`);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No changes provided.' });
    }

    params.push(learnerId);
    const { rows } = await pool.query(
      `UPDATE learners SET ${updates.join(', ')} WHERE id = $${params.length}
       RETURNING id, name, username, sparkly_status, sparkly_daily_limit`,
      params
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Learner not found.' });
    res.json({ learner: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
