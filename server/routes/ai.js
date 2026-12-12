const express = require('express');
const multer = require('multer');
const { GoogleGenAI } = require('@google/genai');
const { pool } = require('../db');
const { requireAdmin, requirePermission } = require('../middleware/auth');
const { normalizeTags, validateMcqItem } = require('../utils/regexParser');

const router = express.Router();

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
  limits: { fileSize: 20 * 1024 * 1024, files: 5 },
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

    res.json({
      chat: chatRes.rows[0],
      messages: msgRes.rows,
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
// POST /api/ai/chat (Persisted chats, Personas, Token Usage, Images & PDFs)
// ============================================================================
router.post('/chat', upload.array('files', 5), async (req, res, next) => {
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
       LIMIT 16`,
      [chatId]
    );
    const history = prevMsgsRes.rows
      .reverse()
      .map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.content }],
      }));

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

    // Save user message first
    await pool.query(
      `INSERT INTO ai_chat_messages (chat_id, role, content, model_id, mode, attachments)
       VALUES ($1, 'user', $2, $3, $4, $5::jsonb)`,
      [chatId, userPromptDisplay, selectedModel, mode, JSON.stringify(attachmentMeta)]
    );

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
