const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { GoogleGenAI } = require('@google/genai');
const { pool } = require('../db');
const { requireAdmin, requirePermission } = require('../middleware/auth');
const { normalizeTags, validateMcqItem } = require('../utils/regexParser');

const router = express.Router();
const ATTACH_SECRET = process.env.JWT_SECRET || 'dev_insecure_change_me_in_production';
const IN_CHAT_HISTORY_LIMIT = 40;

function signAttachmentUrl(attachmentId, adminId) {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24; // 24h
  const sig = crypto
    .createHmac('sha256', ATTACH_SECRET)
    .update(`${attachmentId}:${adminId}:${exp}`)
    .digest('hex');
  return `/api/ai/attachments/${attachmentId}?aid=${adminId}&exp=${exp}&sig=${sig}`;
}

function verifyAttachmentSig(attachmentId, adminId, exp, sig) {
  if (!sig || !exp || !adminId) return false;
  if (Math.floor(Date.now() / 1000) > Number(exp)) return false;
  const expected = crypto
    .createHmac('sha256', ATTACH_SECRET)
    .update(`${attachmentId}:${adminId}:${exp}`)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

// Public-signed image attachment route (before requireAdmin so <img> tags load natively)
router.get('/attachments/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const aid = Number(req.query.aid);
    const exp = Number(req.query.exp);
    const sig = String(req.query.sig || '');
    if (!Number.isInteger(id) || id <= 0 || !verifyAttachmentSig(id, aid, exp, sig)) {
      return res.status(403).send('Invalid or expired attachment link.');
    }
    const { rows } = await pool.query(
      `SELECT mime_type, file_name, data FROM ai_chat_attachments WHERE id = $1 AND admin_id = $2`,
      [id, aid]
    );
    if (rows.length === 0) return res.status(404).send('Attachment not found.');
    res.setHeader('Content-Type', rows[0].mime_type || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(rows[0].data);
  } catch (err) {
    next(err);
  }
});

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/markdown',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      const err = new Error('Unsupported file type. Upload PDF, PNG, JPG, WEBP, GIF, or TXT/MD files.');
      err.statusCode = 400;
      cb(err);
    }
  },
});

// Strict AI access gate: Super Admin always allowed; other admins require can_use_ai = TRUE
router.use(requireAdmin);
router.use(requirePermission('can_use_ai'));

function isAiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

async function listModels() {
  const result = await pool.query(
    `SELECT id, model_id, display_name, is_default, created_at
     FROM ai_models
     ORDER BY is_default DESC, id ASC`
  );
  return result.rows;
}

async function listPersonasForAdmin(adminId) {
  const result = await pool.query(
    `SELECT id, admin_id, name, description, system_prompt, default_model, is_system, created_at
     FROM ai_personas
     WHERE is_system = TRUE OR admin_id = $1
     ORDER BY is_system DESC, id ASC`,
    [adminId]
  );
  return result.rows;
}

// GET /api/ai/status
router.get('/status', async (req, res, next) => {
  try {
    const [models, personas] = await Promise.all([
      listModels(),
      listPersonasForAdmin(req.admin.id),
    ]);
    res.json({
      configured: isAiConfigured(),
      models,
      personas,
      admin_profile: {
        id: req.admin.id,
        name: req.admin.name,
        email: req.admin.email,
        is_super_admin: req.admin.is_super_admin,
        ai_about_me: req.admin.ai_about_me || '',
        ai_memory_enabled: req.admin.ai_memory_enabled !== false,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MODELS
// ============================================================================
router.get('/models', async (_req, res, next) => {
  try {
    const models = await listModels();
    res.json({ models });
  } catch (err) {
    next(err);
  }
});

router.post('/models', async (req, res, next) => {
  try {
    const modelId = String(req.body.model_id || '').trim();
    const displayName = String(req.body.display_name || '').trim() || modelId;

    if (!modelId || modelId.length > 120 || !/^[a-zA-Z0-9._-]+$/.test(modelId)) {
      return res.status(400).json({
        error: 'Enter a valid Gemini model ID (letters, numbers, dots, hyphens, underscores only).',
      });
    }

    const result = await pool.query(
      `INSERT INTO ai_models (model_id, display_name, is_default)
       VALUES ($1, $2, FALSE)
       ON CONFLICT (model_id) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id, model_id, display_name, is_default, created_at`,
      [modelId, displayName.slice(0, 160)]
    );

    res.status(201).json({ model: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/models/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid model ID.' });
    }

    const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM ai_models');
    if (countRes.rows[0].count <= 1) {
      return res.status(400).json({ error: 'At least one AI model must remain available.' });
    }

    const del = await pool.query('DELETE FROM ai_models WHERE id = $1 RETURNING id, is_default', [id]);
    if (del.rows.length === 0) {
      return res.status(404).json({ error: 'Model not found.' });
    }

    if (del.rows[0].is_default) {
      await pool.query(
        `UPDATE ai_models
         SET is_default = TRUE
         WHERE id = (SELECT id FROM ai_models ORDER BY id ASC LIMIT 1)`
      );
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PERSONAS (Built-in QuizSpark AI + custom admin personas)
// ============================================================================
router.get('/personas', async (req, res, next) => {
  try {
    const personas = await listPersonasForAdmin(req.admin.id);
    res.json({ personas });
  } catch (err) {
    next(err);
  }
});

router.post('/personas', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 120);
    const description = String(req.body.description || '').trim().slice(0, 240);
    const systemPrompt = String(req.body.system_prompt || '').trim().slice(0, 8000);
    const defaultModel = String(req.body.default_model || '').trim().slice(0, 120);

    if (!name) {
      return res.status(400).json({ error: 'Persona name is required.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO ai_personas (admin_id, name, description, system_prompt, default_model, is_system)
       VALUES ($1, $2, $3, $4, $5, FALSE)
       RETURNING id, admin_id, name, description, system_prompt, default_model, is_system, created_at`,
      [req.admin.id, name, description, systemPrompt, defaultModel]
    );
    res.status(201).json({ persona: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.put('/personas/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query('SELECT id, admin_id, is_system FROM ai_personas WHERE id = $1', [id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Persona not found.' });
    const row = existing.rows[0];
    if (row.is_system && !req.admin.is_super_admin) {
      return res.status(403).json({ error: 'Only Super Admin can edit the default persona.' });
    }
    if (!row.is_system && row.admin_id !== req.admin.id) {
      return res.status(403).json({ error: 'Cannot edit another admin persona.' });
    }

    const name = String(req.body.name || '').trim().slice(0, 120);
    const description = String(req.body.description || '').trim().slice(0, 240);
    const systemPrompt = String(req.body.system_prompt || '').trim().slice(0, 8000);
    const defaultModel = String(req.body.default_model || '').trim().slice(0, 120);

    if (!name) return res.status(400).json({ error: 'Persona name is required.' });

    const { rows } = await pool.query(
      `UPDATE ai_personas
       SET name = $1, description = $2, system_prompt = $3, default_model = $4
       WHERE id = $5
       RETURNING id, admin_id, name, description, system_prompt, default_model, is_system, created_at`,
      [name, description, systemPrompt, defaultModel, id]
    );
    res.json({ persona: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/personas/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query('SELECT id, admin_id, is_system FROM ai_personas WHERE id = $1', [id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Persona not found.' });
    const row = existing.rows[0];
    if (row.is_system) {
      return res.status(400).json({ error: 'The built-in QuizSpark AI persona cannot be deleted.' });
    }
    if (row.admin_id !== req.admin.id) {
      return res.status(403).json({ error: 'Cannot delete another admin persona.' });
    }

    await pool.query('DELETE FROM ai_personas WHERE id = $1', [id]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// SAVED CHATS (Private per admin_id)
// ============================================================================
router.get('/chats', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.title, c.persona_id, COALESCE(p.name, 'QuizSpark AI') AS persona_name,
              c.model_id, c.created_at, c.updated_at,
              (SELECT COUNT(*)::int FROM ai_chat_messages m WHERE m.chat_id = c.id) AS message_count
       FROM ai_chats c
       LEFT JOIN ai_personas p ON p.id = c.persona_id
       WHERE c.admin_id = $1
       ORDER BY c.updated_at DESC
       LIMIT 100`,
      [req.admin.id]
    );
    res.json({ chats: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/chats/:id', async (req, res, next) => {
  try {
    const chatId = Number(req.params.id);
    const chatRes = await pool.query(
      `SELECT c.id, c.title, c.persona_id, COALESCE(p.name, 'QuizSpark AI') AS persona_name,
              c.model_id, c.created_at, c.updated_at
       FROM ai_chats c
       LEFT JOIN ai_personas p ON p.id = c.persona_id
       WHERE c.id = $1 AND c.admin_id = $2`,
      [chatId, req.admin.id]
    );
    if (chatRes.rows.length === 0) return res.status(404).json({ error: 'Chat not found.' });

    const msgRes = await pool.query(
      `SELECT id, role, content, model_id, mode, attachments, mcqs,
              input_tokens, output_tokens, total_tokens, created_at
       FROM ai_chat_messages
       WHERE chat_id = $1
       ORDER BY id ASC`,
      [chatId]
    );

    const hydratedMessages = msgRes.rows.map((m) => {
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      return {
        ...m,
        attachments: atts.map((a) =>
          a && a.id ? { ...a, url: signAttachmentUrl(a.id, req.admin.id) } : a
        ),
      };
    });

    res.json({
      chat: chatRes.rows[0],
      messages: hydratedMessages,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/chats/:id', async (req, res, next) => {
  try {
    const chatId = Number(req.params.id);
    const title = req.body.title !== undefined ? String(req.body.title || '').trim().slice(0, 200) : undefined;
    const personaId = req.body.persona_id !== undefined ? (req.body.persona_id ? Number(req.body.persona_id) : null) : undefined;

    const existing = await pool.query('SELECT id, title, persona_id FROM ai_chats WHERE id = $1 AND admin_id = $2', [chatId, req.admin.id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Chat not found.' });

    const nextTitle = title !== undefined && title.length > 0 ? title : existing.rows[0].title;
    const nextPersonaId = personaId !== undefined ? personaId : existing.rows[0].persona_id;

    const { rows } = await pool.query(
      `UPDATE ai_chats SET title = $1, persona_id = $2, updated_at = NOW()
       WHERE id = $3 AND admin_id = $4
       RETURNING id, title, persona_id, model_id, created_at, updated_at`,
      [nextTitle, nextPersonaId, chatId, req.admin.id]
    );
    res.json({ chat: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/chats/:id', async (req, res, next) => {
  try {
    const chatId = Number(req.params.id);
    const del = await pool.query('DELETE FROM ai_chats WHERE id = $1 AND admin_id = $2 RETURNING id', [chatId, req.admin.id]);
    if (del.rows.length === 0) return res.status(404).json({ error: 'Chat not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// TOKEN USAGE ANALYTICS (Private per admin_id)
// ============================================================================
router.get('/usage', async (req, res, next) => {
  try {
    const [summaryRes, byModelRes] = await Promise.all([
      pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN m.created_at >= CURRENT_DATE THEN m.input_tokens ELSE 0 END), 0)::int AS today_input,
           COALESCE(SUM(CASE WHEN m.created_at >= CURRENT_DATE THEN m.output_tokens ELSE 0 END), 0)::int AS today_output,
           COALESCE(SUM(CASE WHEN m.created_at >= CURRENT_DATE THEN m.total_tokens ELSE 0 END), 0)::int AS today_total,
           COALESCE(SUM(CASE WHEN m.created_at >= NOW() - INTERVAL '30 days' THEN m.input_tokens ELSE 0 END), 0)::int AS month_input,
           COALESCE(SUM(CASE WHEN m.created_at >= NOW() - INTERVAL '30 days' THEN m.output_tokens ELSE 0 END), 0)::int AS month_output,
           COALESCE(SUM(CASE WHEN m.created_at >= NOW() - INTERVAL '30 days' THEN m.total_tokens ELSE 0 END), 0)::int AS month_total,
           COALESCE(SUM(m.input_tokens), 0)::int AS all_input,
           COALESCE(SUM(m.output_tokens), 0)::int AS all_output,
           COALESCE(SUM(m.total_tokens), 0)::int AS all_total,
           COUNT(*) FILTER (WHERE m.role = 'model')::int AS total_replies
         FROM ai_chat_messages m
         JOIN ai_chats c ON c.id = m.chat_id
         WHERE c.admin_id = $1`,
        [req.admin.id]
      ),
      pool.query(
        `SELECT
           COALESCE(NULLIF(m.model_id, ''), 'unknown') AS model_id,
           COUNT(*)::int AS replies,
           COALESCE(SUM(m.input_tokens), 0)::int AS input_tokens,
           COALESCE(SUM(m.output_tokens), 0)::int AS output_tokens,
           COALESCE(SUM(m.total_tokens), 0)::int AS total_tokens
         FROM ai_chat_messages m
         JOIN ai_chats c ON c.id = m.chat_id
         WHERE c.admin_id = $1 AND m.role = 'model'
         GROUP BY COALESCE(NULLIF(m.model_id, ''), 'unknown')
         ORDER BY total_tokens DESC`,
        [req.admin.id]
      ),
    ]);

    const s = summaryRes.rows[0] || {};
    res.json({
      today: { input_tokens: s.today_input || 0, output_tokens: s.today_output || 0, total_tokens: s.today_total || 0 },
      last_30_days: { input_tokens: s.month_input || 0, output_tokens: s.month_output || 0, total_tokens: s.month_total || 0 },
      all_time: {
        input_tokens: s.all_input || 0,
        output_tokens: s.all_output || 0,
        total_tokens: s.all_total || 0,
        total_replies: s.total_replies || 0,
      },
      by_model: byModelRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// CROSS-CHAT MEMORIES (Private per admin_id, controlled by ai_memory_enabled)
// ============================================================================
router.get('/memories', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, content, source_chat_id, created_at
       FROM ai_memories
       WHERE admin_id = $1
       ORDER BY created_at DESC
       LIMIT 60`,
      [req.admin.id]
    );
    res.json({
      enabled: req.admin.ai_memory_enabled !== false,
      memories: rows,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/memories', async (req, res, next) => {
  try {
    const content = String(req.body?.content || '').trim().slice(0, 500);
    if (!content) return res.status(400).json({ error: 'Memory content is required.' });
    const { rows } = await pool.query(
      `INSERT INTO ai_memories (admin_id, content)
       VALUES ($1, $2)
       RETURNING id, content, source_chat_id, created_at`,
      [req.admin.id, content]
    );
    res.status(201).json({ memory: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/memories/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const del = await pool.query(
      'DELETE FROM ai_memories WHERE id = $1 AND admin_id = $2 RETURNING id',
      [id, req.admin.id]
    );
    if (del.rows.length === 0) return res.status(404).json({ error: 'Memory not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

async function extractAndSaveMemoriesBg({ adminId, chatId, modelId, userMessage, assistantReply }) {
  try {
    if (!userMessage || userMessage.trim().length < 20) return;
    const existingRes = await pool.query(
      `SELECT content FROM ai_memories WHERE admin_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [adminId]
    );
    const existingList = existingRes.rows.map((r) => r.content);
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
    const prompt = `Extract at most 2 concise, enduring personal facts, preferences, or ongoing project details about the user from their message below that would be useful to remember in future chats.
Ignore one-off questions, temporary tasks, or anything already covered by existing memories.
Return ONLY a JSON array of short strings (or [] if nothing worth saving).

Existing memories:
${existingList.length ? existingList.map((m) => `- ${m}`).join('\n') : '(none)'}

User message:
${userMessage.slice(0, 1200)}

Assistant reply (for context only):
${String(assistantReply || '').slice(0, 600)}`;

    const resp = await ai.models.generateContent({
      model: modelId,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { responseMimeType: 'application/json' },
    });
    const raw = (resp.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const lowerExisting = new Set(existingList.map((e) => e.toLowerCase()));
    for (const item of parsed.slice(0, 2)) {
      const clean = String(item || '').trim().slice(0, 400);
      if (clean.length >= 8 && !lowerExisting.has(clean.toLowerCase())) {
        lowerExisting.add(clean.toLowerCase());
        await pool.query(
          `INSERT INTO ai_memories (admin_id, content, source_chat_id) VALUES ($1, $2, $3)`,
          [adminId, clean, chatId]
        );
      }
    }
  } catch {
    // Non-critical background task; ignore failures silently
  }
}

async function persistChatAttachments({ adminId, chatId, messageId, files }) {
  const savedMeta = [];
  for (const file of files) {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      const ins = await pool.query(
        `INSERT INTO ai_chat_attachments (admin_id, chat_id, message_id, file_name, mime_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [adminId, chatId, messageId, file.originalname || 'image', file.mimetype, file.size || file.buffer.length, file.buffer]
      );
      const attId = ins.rows[0].id;
      savedMeta.push({
        id: attId,
        name: file.originalname,
        type: file.mimetype,
        size: file.size,
        url: signAttachmentUrl(attId, adminId),
      });
    } else {
      savedMeta.push({
        name: file.originalname,
        type: file.mimetype,
        size: file.size,
      });
    }
  }
  return savedMeta;
}

async function prepareChatContext(req) {
  const message = String(req.body.message || '').trim();
  const files = Array.isArray(req.files) ? req.files : [];
  const mode = req.body.mode === 'extract_mcqs' ? 'extract_mcqs' : 'chat';

  const [availableModels, availablePersonas] = await Promise.all([
    listModels(),
    listPersonasForAdmin(req.admin.id),
  ]);

  const requestedPersonaId = req.body.persona_id ? Number(req.body.persona_id) : null;
  const defaultPersona = availablePersonas.find((p) => p.is_system) || availablePersonas[0] || null;
  const activePersona =
    (requestedPersonaId && availablePersonas.find((p) => p.id === requestedPersonaId)) || defaultPersona;

  const requestedModel = String(req.body.model || '').trim();
  const fallbackModel =
    activePersona?.default_model ||
    availableModels.find((m) => m.is_default)?.model_id ||
    availableModels[0]?.model_id ||
    'gemini-4-hydrogen';
  const selectedModel = requestedModel || fallbackModel;

  let chatId = req.body.chat_id ? Number(req.body.chat_id) : null;
  let chatTitle = 'New Chat';

  if (chatId) {
    const check = await pool.query('SELECT id, title FROM ai_chats WHERE id = $1 AND admin_id = $2', [chatId, req.admin.id]);
    if (check.rows.length === 0) {
      chatId = null;
    } else {
      chatTitle = check.rows[0].title;
    }
  }

  if (!chatId) {
    const seedTitle = (message || files.map((f) => f.originalname).join(', ') || 'New Chat')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 72);
    chatTitle = seedTitle.length === 72 ? `${seedTitle}…` : seedTitle;
    const created = await pool.query(
      `INSERT INTO ai_chats (admin_id, title, persona_id, model_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, title`,
      [req.admin.id, chatTitle, activePersona ? activePersona.id : null, selectedModel]
    );
    chatId = created.rows[0].id;
    chatTitle = created.rows[0].title;
  }

  // Expanded in-chat memory: load last 40 messages
  const prevMsgsRes = await pool.query(
    `SELECT role, content
     FROM ai_chat_messages
     WHERE chat_id = $1 AND TRIM(content) <> ''
     ORDER BY id DESC
     LIMIT $2`,
    [chatId, IN_CHAT_HISTORY_LIMIT]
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
  // Ensure history ends on a 'model' turn so the new 'user' turn always alternates cleanly
  if (history.length > 0 && history[history.length - 1].role === 'user') {
    history.push({ role: 'model', parts: [{ text: '(Previous response was stopped.)' }] });
  }

  const currentParts = [];
  for (const file of files) {
    if (file.mimetype === 'text/plain' || file.mimetype === 'text/markdown') {
      currentParts.push({
        text: `[Attached file: ${file.originalname}]\n${file.buffer.toString('utf8')}`,
      });
    } else {
      currentParts.push({
        inlineData: {
          mimeType: file.mimetype,
          data: file.buffer.toString('base64'),
        },
      });
    }
  }

  const userPromptDisplay =
    message ||
    (mode === 'extract_mcqs'
      ? `Extract MCQs from ${files.map((f) => f.originalname).join(', ')}`
      : `Analyze ${files.map((f) => f.originalname).join(', ')}`);

  if (mode === 'extract_mcqs') {
    const userContext = message ? `\nAdditional admin instructions: ${message}` : '';
    currentParts.push({
      text: `Analyze the attached document(s)/image(s) and instructions, and generate or extract multiple-choice questions (MCQs).
Return ONLY a valid JSON array (no markdown fences, no extra commentary) where each item has:
{
  "book": "string (optional or infer from content)",
  "unit": "string (optional or infer from content)",
  "chapter": "string (optional — leave empty if not used)",
  "unit_topic": "string (optional or infer from content)",
  "question_text": "string",
  "option_a": "string",
  "option_b": "string",
  "option_c": "string",
  "option_d": "string",
  "correct_option": "A" | "B" | "C" | "D",
  "explanation": "string (concise 1-2 sentence explanation)",
  "tags": ["Book Question" | "General" | "Past Paper"]
}
Strip leading labels like "A)" or "1." from question and option text.${userContext}`,
    });
  } else {
    currentParts.push({
      text: message || 'Please analyze the attached file(s) and summarize the key points clearly.',
    });
  }

  // Persona prompt + About Me + Cross-chat memories (when enabled)
  const personaPrompt =
    (activePersona?.system_prompt || '').trim() ||
    'You are QuizSpark AI, a helpful assistant. Reply naturally and concisely in clean Markdown.';
  const aboutMe = (req.admin.ai_about_me || '').trim();
  const promptBlocks = [personaPrompt];
  if (aboutMe) {
    promptBlocks.push(`User context provided by the admin:\n${aboutMe}`);
  }
  if (req.admin.ai_memory_enabled !== false) {
    const memRes = await pool.query(
      `SELECT content FROM ai_memories WHERE admin_id = $1 ORDER BY created_at DESC LIMIT 25`,
      [req.admin.id]
    );
    if (memRes.rows.length > 0) {
      promptBlocks.push(
        `Saved cross-chat memory about this user (use silently when relevant):\n${memRes.rows.map((r) => `- ${r.content}`).join('\n')}`
      );
    }
  }
  const combinedSystemPrompt = promptBlocks.join('\n\n');

  const rawThinking = String(req.body.thinking_level || 'low').trim().toUpperCase();
  const thinkingLevel = ['LOW', 'MEDIUM', 'HIGH'].includes(rawThinking) ? rawThinking : 'LOW';

  return {
    message,
    files,
    mode,
    activePersona,
    selectedModel,
    chatId,
    chatTitle,
    history,
    currentParts,
    userPromptDisplay,
    combinedSystemPrompt,
    thinkingLevel,
  };
}

// ============================================================================
// POST /api/ai/chat/stream (Live SSE Streaming for Chat mode)
// ============================================================================
router.post('/chat/stream', upload.array('files', 10), async (req, res) => {
  if (!isAiConfigured()) {
    return res.status(400).json({
      error: 'GEMINI_API_KEY is not configured in .env on the server. Add GEMINI_API_KEY to enable the AI Assistant.',
    });
  }

  const message = String(req.body.message || '').trim();
  const files = Array.isArray(req.files) ? req.files : [];
  if (!message && files.length === 0) {
    return res.status(400).json({ error: 'Enter a message or attach an image/PDF.' });
  }

  let aborted = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      aborted = true;
    }
  });

  const sendEvent = (payload) => {
    if (!aborted && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const ctx = await prepareChatContext(req);

    // Save user message and persist any uploaded image attachments right away
    const userMsgIns = await pool.query(
      `INSERT INTO ai_chat_messages (chat_id, role, content, model_id, mode, attachments)
       VALUES ($1, 'user', $2, $3, $4, '[]'::jsonb)
       RETURNING id`,
      [ctx.chatId, ctx.userPromptDisplay, ctx.selectedModel, ctx.mode]
    );
    const userMsgId = userMsgIns.rows[0].id;
    const savedAttachments = await persistChatAttachments({
      adminId: req.admin.id,
      chatId: ctx.chatId,
      messageId: userMsgId,
      files: ctx.files,
    });
    if (savedAttachments.length > 0) {
      await pool.query(
        `UPDATE ai_chat_messages SET attachments = $1::jsonb WHERE id = $2`,
        [JSON.stringify(savedAttachments), userMsgId]
      );
    }

    // Begin SSE stream
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sendEvent({
      type: 'meta',
      chat_id: ctx.chatId,
      chat_title: ctx.chatTitle,
      model: ctx.selectedModel,
      attachments: savedAttachments,
    });

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
    const contents = [...ctx.history, { role: 'user', parts: ctx.currentParts }];
    const baseConfig = { systemInstruction: ctx.combinedSystemPrompt };

    let fullText = '';
    let usageMeta = {};

    const consumeStream = async (cfg) => {
      const stream = await ai.models.generateContentStream({
        model: ctx.selectedModel,
        contents,
        config: cfg,
      });
      for await (const chunk of stream) {
        if (aborted) break;
        const piece = chunk.text || '';
        if (piece) {
          fullText += piece;
          sendEvent({ type: 'delta', text: piece });
        }
        if (chunk.usageMetadata) {
          usageMeta = chunk.usageMetadata;
        }
      }
    };

    try {
      await consumeStream({
        ...baseConfig,
        thinkingConfig: { thinkingLevel: ctx.thinkingLevel },
      });
    } catch (thinkErr) {
      const msg = String(thinkErr?.message || '').toLowerCase();
      if (!fullText && (msg.includes('thinking') || msg.includes('invalid argument') || msg.includes('unknown field'))) {
        await consumeStream(baseConfig);
      } else {
        throw thinkErr;
      }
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
      `INSERT INTO ai_chat_messages (chat_id, role, content, model_id, mode, input_tokens, output_tokens, total_tokens)
       VALUES ($1, 'model', $2, $3, $4, $5, $6, $7)`,
      [ctx.chatId, finalReply, ctx.selectedModel, ctx.mode, inputTokens, outputTokens, totalTokens]
    );
    await pool.query(
      `UPDATE ai_chats SET model_id = $1, persona_id = $2, updated_at = NOW() WHERE id = $3`,
      [ctx.selectedModel, ctx.activePersona ? ctx.activePersona.id : null, ctx.chatId]
    );

    sendEvent({
      type: 'done',
      chat_id: ctx.chatId,
      chat_title: ctx.chatTitle,
      model: ctx.selectedModel,
      mode: ctx.mode,
      reply: finalReply,
      attachments: savedAttachments,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens },
    });
    res.end();

    if (req.admin.ai_memory_enabled !== false && ctx.mode === 'chat') {
      extractAndSaveMemoriesBg({
        adminId: req.admin.id,
        chatId: ctx.chatId,
        modelId: ctx.selectedModel,
        userMessage: ctx.message,
        assistantReply: finalReply,
      });
    }
  } catch (err) {
    if (!res.headersSent) {
      const status = err?.status || err?.statusCode || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || 'Gemini streaming request failed.',
      });
    }
    sendEvent({ type: 'error', error: err?.message || 'Gemini streaming request failed.' });
    if (!res.writableEnded) res.end();
  }
});

// ============================================================================
// POST /api/ai/chat (Non-streaming JSON route — used for Extract MCQs & fallback)
// ============================================================================
router.post('/chat', upload.array('files', 10), async (req, res, next) => {
  try {
    if (!isAiConfigured()) {
      return res.status(400).json({
        error: 'GEMINI_API_KEY is not configured in .env on the server. Add GEMINI_API_KEY to enable the AI Assistant.',
      });
    }

    const message = String(req.body.message || '').trim();
    const files = Array.isArray(req.files) ? req.files : [];
    const mode = req.body.mode === 'extract_mcqs' ? 'extract_mcqs' : 'chat';

    if (!message && files.length === 0) {
      return res.status(400).json({ error: 'Enter a message or attach an image/PDF.' });
    }

    const [availableModels, availablePersonas] = await Promise.all([
      listModels(),
      listPersonasForAdmin(req.admin.id),
    ]);

    const requestedPersonaId = req.body.persona_id ? Number(req.body.persona_id) : null;
    const defaultPersona = availablePersonas.find((p) => p.is_system) || availablePersonas[0] || null;
    const activePersona =
      (requestedPersonaId && availablePersonas.find((p) => p.id === requestedPersonaId)) || defaultPersona;

    const requestedModel = String(req.body.model || '').trim();
    const fallbackModel =
      activePersona?.default_model ||
      availableModels.find((m) => m.is_default)?.model_id ||
      availableModels[0]?.model_id ||
      'gemini-4-hydrogen';
    const selectedModel = requestedModel || fallbackModel;

    // Resolve or auto-create persisted chat
    let chatId = req.body.chat_id ? Number(req.body.chat_id) : null;
    let chatTitle = 'New Chat';

    if (chatId) {
      const check = await pool.query('SELECT id, title FROM ai_chats WHERE id = $1 AND admin_id = $2', [chatId, req.admin.id]);
      if (check.rows.length === 0) {
        chatId = null;
      } else {
        chatTitle = check.rows[0].title;
      }
    }

    if (!chatId) {
      const seedTitle = (message || files.map((f) => f.originalname).join(', ') || 'New Chat')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 72);
      chatTitle = seedTitle.length === 72 ? `${seedTitle}…` : seedTitle;
      const created = await pool.query(
        `INSERT INTO ai_chats (admin_id, title, persona_id, model_id)
         VALUES ($1, $2, $3, $4)
         RETURNING id, title`,
        [req.admin.id, chatTitle, activePersona ? activePersona.id : null, selectedModel]
      );
      chatId = created.rows[0].id;
      chatTitle = created.rows[0].title;
    }

    // Load recent server-side history for this chat
    const prevMsgsRes = await pool.query(
      `SELECT role, content
       FROM ai_chat_messages
       WHERE chat_id = $1 AND TRIM(content) <> ''
       ORDER BY id DESC
       LIMIT ${IN_CHAT_HISTORY_LIMIT}`,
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

    // Build attachment metadata + Gemini inline parts
    const attachmentMeta = files.map((f) => ({ name: f.originalname, type: f.mimetype, size: f.size }));
    const currentParts = [];
    for (const file of files) {
      if (file.mimetype === 'text/plain' || file.mimetype === 'text/markdown') {
        currentParts.push({
          text: `[Attached file: ${file.originalname}]\n${file.buffer.toString('utf8')}`,
        });
      } else {
        currentParts.push({
          inlineData: {
            mimeType: file.mimetype,
            data: file.buffer.toString('base64'),
          },
        });
      }
    }

    const userPromptDisplay =
      message ||
      (mode === 'extract_mcqs'
        ? `Extract MCQs from ${files.map((f) => f.originalname).join(', ')}`
        : `Analyze ${files.map((f) => f.originalname).join(', ')}`);

    if (mode === 'extract_mcqs') {
      const userContext = message ? `\nAdditional admin instructions: ${message}` : '';
      currentParts.push({
        text: `Analyze the attached document(s)/image(s) and instructions, and generate or extract multiple-choice questions (MCQs).
Return ONLY a valid JSON array (no markdown fences, no extra commentary) where each item has:
{
  "book": "string (optional or infer from content)",
  "unit": "string (optional or infer from content)",
  "chapter": "string (optional — leave empty if not used)",
  "unit_topic": "string (optional or infer from content)",
  "question_text": "string",
  "option_a": "string",
  "option_b": "string",
  "option_c": "string",
  "option_d": "string",
  "correct_option": "A" | "B" | "C" | "D",
  "explanation": "string (concise 1-2 sentence explanation)",
  "tags": ["Book Question" | "General" | "Past Paper"]
}
Strip leading labels like "A)" or "1." from question and option text.${userContext}`,
      });
    } else {
      currentParts.push({
        text: message || 'Please analyze the attached file(s) and summarize the key points clearly.',
      });
    }

    // Compose persona system prompt + optional admin about-me context
    const personaPrompt =
      (activePersona?.system_prompt || '').trim() ||
      'You are QuizSpark AI, a helpful assistant. Reply naturally and concisely in clean Markdown.';
    const aboutMe = (req.admin.ai_about_me || '').trim();
    const combinedSystemPrompt = aboutMe
      ? `${personaPrompt}\n\nUser context provided by the admin:\n${aboutMe}`
      : personaPrompt;

    const rawThinking = String(req.body.thinking_level || 'low').trim().toUpperCase();
    const thinkingLevel = ['LOW', 'MEDIUM', 'HIGH'].includes(rawThinking) ? rawThinking : 'LOW';

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
    const contents = [...history, { role: 'user', parts: currentParts }];
    const baseConfig =
      mode === 'extract_mcqs'
        ? { responseMimeType: 'application/json' }
        : { systemInstruction: combinedSystemPrompt };

    let response;
    try {
      response = await ai.models.generateContent({
        model: selectedModel,
        contents,
        config: {
          ...baseConfig,
          thinkingConfig: { thinkingLevel },
        },
      });
    } catch (thinkErr) {
      const msg = String(thinkErr?.message || '').toLowerCase();
      if (msg.includes('thinking') || msg.includes('invalid argument') || msg.includes('unknown field')) {
        response = await ai.models.generateContent({
          model: selectedModel,
          contents,
          config: baseConfig,
        });
      } else {
        throw thinkErr;
      }
    }

    const rawText = (response.text || '').trim();
    const usageMeta = response.usageMetadata || {};
    const inputTokens = Number(usageMeta.promptTokenCount || 0);
    const outputTokens = Number(usageMeta.candidatesTokenCount || 0);
    const totalTokens = Number(usageMeta.totalTokenCount || inputTokens + outputTokens);

    // Save user message + persist uploaded image attachments
    const userMsgIns = await pool.query(
      `INSERT INTO ai_chat_messages (chat_id, role, content, model_id, mode, attachments)
       VALUES ($1, 'user', $2, $3, $4, '[]'::jsonb)
       RETURNING id`,
      [chatId, userPromptDisplay, selectedModel, mode]
    );
    const savedAttachments = await persistChatAttachments({
      adminId: req.admin.id,
      chatId,
      messageId: userMsgIns.rows[0].id,
      files,
    });
    if (savedAttachments.length > 0) {
      await pool.query(
        `UPDATE ai_chat_messages SET attachments = $1::jsonb WHERE id = $2`,
        [JSON.stringify(savedAttachments), userMsgIns.rows[0].id]
      );
    }

    if (mode === 'extract_mcqs') {
      let parsed;
      try {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        parsed = JSON.parse(cleaned);
      } catch (_e) {
        return res.status(422).json({
          error: 'AI returned text that could not be parsed as MCQs. Try Chat mode or clarify your prompt.',
          raw_reply: rawText,
          chat_id: chatId,
          chat_title: chatTitle,
        });
      }

      if (!Array.isArray(parsed)) {
        return res.status(422).json({
          error: 'AI did not return an array of MCQs.',
          raw_reply: rawText,
          chat_id: chatId,
          chat_title: chatTitle,
        });
      }

      const mcqs = parsed.map((row, idx) => {
        const ans = String(row.correct_option || '').trim().toUpperCase();
        const item = {
          temp_id: `ai_chat_${Date.now()}_${idx}`,
          book: String(row.book || '').trim(),
          unit: String(row.unit || '').trim(),
          chapter: String(row.chapter || '').trim(),
          unit_topic: String(row.unit_topic || '').trim(),
          question_text: String(row.question_text || '').trim(),
          option_a: String(row.option_a || '').trim(),
          option_b: String(row.option_b || '').trim(),
          option_c: String(row.option_c || '').trim(),
          option_d: String(row.option_d || '').trim(),
          correct_option: ['A', 'B', 'C', 'D'].includes(ans) ? ans : '',
          explanation: String(row.explanation || '').trim(),
          tags: normalizeTags(row.tags, ['General']),
        };
        item.warnings = validateMcqItem(item);
        return item;
      });

      const replySummary = `Generated **${mcqs.length} MCQ${mcqs.length === 1 ? '' : 's'}** ready to review and save.`;

      await pool.query(
        `INSERT INTO ai_chat_messages (chat_id, role, content, model_id, mode, mcqs, input_tokens, output_tokens, total_tokens)
         VALUES ($1, 'model', $2, $3, $4, $5::jsonb, $6, $7, $8)`,
        [chatId, replySummary, selectedModel, mode, JSON.stringify(mcqs), inputTokens, outputTokens, totalTokens]
      );
      await pool.query(
        `UPDATE ai_chats SET model_id = $1, persona_id = $2, updated_at = NOW() WHERE id = $3`,
        [selectedModel, activePersona ? activePersona.id : null, chatId]
      );

      return res.json({
        chat_id: chatId,
        chat_title: chatTitle,
        persona_id: activePersona ? activePersona.id : null,
        persona_name: activePersona ? activePersona.name : 'QuizSpark AI',
        model: selectedModel,
        mode,
        reply: replySummary,
        mcqs,
        attachments: savedAttachments,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens },
      });
    }

    const finalReply = rawText || '(No response text returned)';
    await pool.query(
      `INSERT INTO ai_chat_messages (chat_id, role, content, model_id, mode, input_tokens, output_tokens, total_tokens)
       VALUES ($1, 'model', $2, $3, $4, $5, $6, $7)`,
      [chatId, finalReply, selectedModel, mode, inputTokens, outputTokens, totalTokens]
    );
    await pool.query(
      `UPDATE ai_chats SET model_id = $1, persona_id = $2, updated_at = NOW() WHERE id = $3`,
      [selectedModel, activePersona ? activePersona.id : null, chatId]
    );

    res.json({
      chat_id: chatId,
      chat_title: chatTitle,
      persona_id: activePersona ? activePersona.id : null,
      persona_name: activePersona ? activePersona.name : 'QuizSpark AI',
      model: selectedModel,
      mode,
      reply: finalReply,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens },
    });
  } catch (err) {
    const status = err?.status || err?.statusCode || 500;
    const msg = err?.message || 'Gemini API request failed.';
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: msg });
  }
});

module.exports = router;
