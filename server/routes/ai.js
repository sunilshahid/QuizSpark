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

router.use(requireAdmin);
router.use(requirePermission('can_upload'));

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

// GET /api/ai/status
router.get('/status', async (_req, res, next) => {
  try {
    const models = await listModels();
    res.json({
      configured: isAiConfigured(),
      models,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/ai/models
router.get('/models', async (_req, res, next) => {
  try {
    const models = await listModels();
    res.json({ models });
  } catch (err) {
    next(err);
  }
});

// POST /api/ai/models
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

// DELETE /api/ai/models/:id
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

// POST /api/ai/chat (supports chat, images, and PDFs)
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

    const availableModels = await listModels();
    const requestedModel = String(req.body.model || '').trim();
    const fallbackModel =
      availableModels.find((m) => m.is_default)?.model_id ||
      availableModels[0]?.model_id ||
      'gemini-4-hydrogen';
    const selectedModel = requestedModel || fallbackModel;

    let history = [];
    if (req.body.history) {
      try {
        const parsedHistory = JSON.parse(req.body.history);
        if (Array.isArray(parsedHistory)) {
          history = parsedHistory
            .slice(-16)
            .filter(
              (turn) =>
                turn &&
                (turn.role === 'user' || turn.role === 'model') &&
                typeof turn.text === 'string' &&
                turn.text.trim().length > 0
            )
            .map((turn) => ({
              role: turn.role,
              parts: [{ text: turn.text.trim() }],
            }));
        }
      } catch (_e) {
        // Ignore malformed history JSON
      }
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

    if (mode === 'extract_mcqs') {
      const userContext = message ? `\nAdditional admin instructions: ${message}` : '';
      currentParts.push({
        text: `Analyze the attached document(s)/image(s) and instructions, and generate or extract multiple-choice questions (MCQs).
Return ONLY a valid JSON array (no markdown fences, no extra commentary) where each item has:
{
  "chapter": "string (optional or infer from content)",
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

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });

    const contents = [...history, { role: 'user', parts: currentParts }];
    const config =
      mode === 'extract_mcqs'
        ? { responseMimeType: 'application/json' }
        : {
            systemInstruction:
              'You are QuizSpark AI, a helpful study and content-creation assistant for QuizSpark admins. Give clear, structured Markdown responses using headings, bullet points, and bold key terms when appropriate.',
          };

    const response = await ai.models.generateContent({
      model: selectedModel,
      contents,
      config,
    });

    const rawText = (response.text || '').trim();

    if (mode === 'extract_mcqs') {
      let parsed;
      try {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        parsed = JSON.parse(cleaned);
      } catch (_e) {
        return res.status(422).json({
          error: 'AI returned text that could not be parsed as MCQs. Try Switch to "Chat & Study" or clarify your prompt.',
          raw_reply: rawText,
        });
      }

      if (!Array.isArray(parsed)) {
        return res.status(422).json({
          error: 'AI did not return an array of MCQs.',
          raw_reply: rawText,
        });
      }

      const mcqs = parsed.map((row, idx) => {
        const ans = String(row.correct_option || '').trim().toUpperCase();
        const item = {
          temp_id: `ai_chat_${Date.now()}_${idx}`,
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

      return res.json({
        model: selectedModel,
        mode,
        reply: `Generated ${mcqs.length} MCQ${mcqs.length === 1 ? '' : 's'} ready to review and save.`,
        mcqs,
      });
    }

    res.json({
      model: selectedModel,
      mode,
      reply: rawText || '(No response text returned)',
    });
  } catch (err) {
    const status = err?.status || err?.statusCode || 500;
    const msg = err?.message || 'Gemini API request failed.';
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: msg });
  }
});

module.exports = router;
