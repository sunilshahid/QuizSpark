const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const multer = require('multer');
const { PDFDocument } = require('pdf-lib');
const { GoogleGenAI } = require('@google/genai');
const { pool } = require('../db');
const { requireAdmin, requirePermission } = require('../middleware/auth');
const { normalizeTags, validateMcqItem } = require('../utils/regexParser');

const router = express.Router();

const PDF_COMPRESS_THRESHOLD_BYTES = 3 * 1024 * 1024; // Auto-compress PDFs larger than 3 MB via Ghostscript
const PDF_SPLIT_THRESHOLD_BYTES = 2 * 1024 * 1024; // Split PDFs larger than 2 MB
const PDF_CHUNK_MAX_BYTES = Math.floor(1.9 * 1024 * 1024); // Target <= 1.9 MB per part

const EXT_TO_MIME = {
  '.pdf': 'application/pdf',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.json': 'application/json',
  '.rtf': 'application/rtf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const ALLOWED_SOURCE_MIMES = new Set(Object.values(EXT_TO_MIME));

function resolveSourceMime(file) {
  const rawMime = String(file?.mimetype || '').toLowerCase().trim();
  if (ALLOWED_SOURCE_MIMES.has(rawMime)) return rawMime;
  const ext = path.extname(String(file?.originalname || '')).toLowerCase();
  if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  return '';
}

const uploadSource = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(String(file.originalname || '')).slice(0, 12).replace(/[^a-zA-Z0-9.]/g, '');
      cb(null, `bookly_${Date.now()}_${Math.random().toString(36).slice(2, 10)}${safeExt}`);
    },
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 }, // 100 MB per file (Gemini File Search cap)
  fileFilter: (_req, file, cb) => {
    const resolved = resolveSourceMime(file);
    if (resolved) {
      file.resolvedMimeType = resolved;
      cb(null, true);
    } else {
      const err = new Error(
        'Unsupported file type. Upload PDF, PPTX, PPT, DOCX, DOC, XLSX, CSV, TXT, MD, HTML, JSON, RTF, or image files.'
      );
      err.statusCode = 400;
      cb(err);
    }
  },
});

// Strict Bookly LM access gate: Super Admin always allowed; other admins require can_use_bookly_lm = TRUE
router.use(requireAdmin);
router.use(requirePermission('can_use_bookly_lm'));

function isAiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

function getAiClient() {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
}

function formatGeminiError(err) {
  const raw = String(err?.message || err || 'Indexing failed.').trim();
  let code = Number(err?.status || err?.statusCode || 0);
  let statusText = '';
  let innerMessage = '';

  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw);
      const e = parsed?.error || parsed;
      if (e?.code) code = Number(e.code);
      if (e?.status) statusText = String(e.status);
      if (e?.message) innerMessage = String(e.message);
    } catch {
      // Ignore JSON parse errors
    }
  }

  const combined = `${raw} ${statusText} ${innerMessage}`.toLowerCase();
  if (code === 503 || combined.includes('service unavailable') || combined.includes('overloaded')) {
    return 'Gemini indexing server is temporarily overloaded (503). Please try again in a moment.';
  }
  if (code === 429 || combined.includes('resource_exhausted') || combined.includes('quota') || combined.includes('rate limit')) {
    return 'Gemini free-tier rate limit reached (429). Wait a minute and try again.';
  }
  if (code === 413 || combined.includes('too large') || combined.includes('payload')) {
    return 'File exceeds Gemini upload size limit.';
  }
  if (innerMessage) return innerMessage.slice(0, 400);
  if (statusText && code) return `Gemini API error (${code} ${statusText}).`;
  return raw.slice(0, 400);
}

function isRetryableGeminiError(err) {
  const raw = String(err?.message || err || '').toLowerCase();
  const code = Number(err?.status || err?.statusCode || 0);
  return (
    code === 503 ||
    code === 500 ||
    code === 502 ||
    code === 504 ||
    code === 429 ||
    raw.includes('503') ||
    raw.includes('service unavailable') ||
    raw.includes('overloaded') ||
    raw.includes('429') ||
    raw.includes('econnreset') ||
    raw.includes('etimedout') ||
    raw.includes('fetch failed')
  );
}

async function listModels() {
  const result = await pool.query(
    `SELECT id, model_id, display_name, is_default, created_at
     FROM ai_models
     ORDER BY is_default DESC, id ASC`
  );
  return result.rows;
}

async function createGeminiFileSearchStore(ai, displayName) {
  try {
    const store = await ai.fileSearchStores.create({
      config: {
        displayName: String(displayName || 'Bookly Notebook').slice(0, 120),
        embeddingModel: 'models/gemini-embedding-2',
      },
    });
    return store.name;
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('embedding') || msg.includes('invalid') || msg.includes('unknown')) {
      const store = await ai.fileSearchStores.create({
        config: {
          displayName: String(displayName || 'Bookly Notebook').slice(0, 120),
        },
      });
      return store.name;
    }
    throw err;
  }
}

function compressPdfWithGhostscript(inputPath) {
  return new Promise((resolve) => {
    const outPath = `${inputPath}.compressed.pdf`;
    const args = [
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.4',
      '-dPDFSETTINGS=/ebook',
      '-dDownsampleColorImages=true',
      '-dDownsampleGrayImages=true',
      '-dColorImageDownsampleType=/Bicubic',
      '-dGrayImageDownsampleType=/Bicubic',
      '-dColorImageResolution=144',
      '-dGrayImageResolution=144',
      '-dAutoFilterColorImages=false',
      '-dColorImageFilter=/DCTEncode',
      '-dJPEGQ=50',
      '-dNOPAUSE',
      '-dQUIET',
      '-dBATCH',
      `-sOutputFile=${outPath}`,
      inputPath,
    ];
    execFile('gs', args, { timeout: 180000 }, async (err) => {
      if (err) {
        fs.promises.unlink(outPath).catch(() => {});
        return resolve({ compressedPath: null });
      }
      try {
        const [origStat, compStat] = await Promise.all([
          fs.promises.stat(inputPath),
          fs.promises.stat(outPath),
        ]);
        if (compStat.size > 0 && compStat.size < origStat.size * 0.95) {
          return resolve({ compressedPath: outPath, sizeBytes: compStat.size });
        }
        fs.promises.unlink(outPath).catch(() => {});
        return resolve({ compressedPath: null });
      } catch {
        fs.promises.unlink(outPath).catch(() => {});
        return resolve({ compressedPath: null });
      }
    });
  });
}

async function splitPdfUnderLimit(pdfBuffer, maxBytes = PDF_CHUNK_MAX_BYTES) {
  const srcDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  if (totalPages <= 1) {
    return [
      {
        partIndex: 1,
        startPage: 1,
        endPage: 1,
        pageRange: 'p. 1',
        bytes: pdfBuffer,
        sizeBytes: pdfBuffer.length,
      },
    ];
  }

  // Estimate initial page count per chunk slightly below maxBytes
  const targetBytes = Math.floor(maxBytes * 0.9);
  const estPages = Math.max(1, Math.floor((totalPages * targetBytes) / pdfBuffer.length));
  const chunks = [];

  let start = 0;
  let partIndex = 1;
  while (start < totalPages) {
    let count = Math.min(estPages, totalPages - start);
    let savedBytes = null;

    while (count >= 1) {
      const chunkDoc = await PDFDocument.create();
      const pageIndices = [];
      for (let i = start; i < start + count; i++) pageIndices.push(i);
      const copied = await chunkDoc.copyPages(srcDoc, pageIndices);
      for (const page of copied) chunkDoc.addPage(page);
      const out = await chunkDoc.save();

      if (out.length <= maxBytes || count === 1) {
        savedBytes = Buffer.from(out);
        break;
      }
      // Shrink proportionally (at least by 1 page) so it fits under 10 MB
      const ratio = (maxBytes * 0.88) / out.length;
      const nextCount = Math.max(1, Math.min(count - 1, Math.floor(count * ratio)));
      count = nextCount;
    }

    const fromPage = start + 1;
    const toPage = start + count;
    chunks.push({
      partIndex,
      startPage: fromPage,
      endPage: toPage,
      pageRange: fromPage === toPage ? `p. ${fromPage}` : `pp. ${fromPage}-${toPage}`,
      bytes: savedBytes,
      sizeBytes: savedBytes.length,
    });
    start += count;
    partIndex += 1;
  }

  return chunks;
}

async function uploadBufferToStoreWithRetry(ai, { buffer, mimeType, displayName, storeName, customMetadata }) {
  const maxAttempts = 3;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const blob = new Blob([buffer], { type: mimeType });
      const uploadConfig = {
        displayName: String(displayName || 'source').slice(0, 120),
        mimeType,
      };
      if (Array.isArray(customMetadata) && customMetadata.length > 0) {
        uploadConfig.customMetadata = customMetadata;
      }

      let operation = await ai.fileSearchStores.uploadToFileSearchStore({
        file: blob,
        fileSearchStoreName: storeName,
        config: uploadConfig,
      });

      // Poll indexing operation (up to 5 minutes per chunk)
      const startedAt = Date.now();
      while (operation && !operation.done) {
        if (Date.now() - startedAt > 300000) {
          throw new Error('Indexing timed out after 5 minutes.');
        }
        await new Promise((r) => setTimeout(r, 2500));
        operation = await ai.operations.get({ operation });
      }

      if (operation?.error) {
        const opErr = new Error(operation.error.message || JSON.stringify(operation.error));
        if (operation.error.code) opErr.status = Number(operation.error.code);
        throw opErr;
      }

      const docName = String(operation?.response?.documentName || operation?.metadata?.documentName || '').slice(0, 255);
      return { docName };
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isRetryableGeminiError(err)) {
        const delayMs = attempt === 1 ? 3000 : 7000;
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function makeSplitChildLabels(parentLabel) {
  const base = String(parentLabel || 'Part 1').replace(/\/\d+$/, '').trim();
  if (/[a-z]$/i.test(base)) {
    return [`${base}1`, `${base}2`];
  }
  return [`${base}a`, `${base}b`];
}

async function recalculateSourceStatus(sourceId) {
  const remaining = await pool.query(
    `SELECT id, status, size_bytes, error_message FROM bookly_source_parts WHERE source_id = $1`,
    [sourceId]
  );
  if (remaining.rows.length === 0) return null;
  const total = remaining.rows.length;
  const ready = remaining.rows.filter((r) => r.status === 'ready').length;
  const indexing = remaining.rows.filter((r) => r.status === 'indexing').length;
  const failed = remaining.rows.filter((r) => r.status === 'error');
  const totalBytes = remaining.rows.reduce((sum, r) => sum + Number(r.size_bytes || 0), 0);

  let status = 'ready';
  let errMsg = '';
  if (indexing > 0) {
    status = 'indexing';
    errMsg = '';
  } else if (ready === total) {
    status = 'ready';
    errMsg = '';
  } else if (ready > 0) {
    status = 'partial';
    errMsg = `${ready}/${total} parts ready; ${failed.length} failed (${failed[0]?.error_message || 'Indexing failed'})`;
  } else {
    status = 'error';
    errMsg = failed[0]?.error_message || 'All parts failed to index.';
  }

  await pool.query(
    `UPDATE bookly_sources SET part_count = $1, size_bytes = $2, status = $3, error_message = $4 WHERE id = $5`,
    [total, totalBytes, status, errMsg, sourceId]
  );
  return status;
}

async function attachPartsToSources(sources) {
  if (!sources || sources.length === 0) return [];
  const ids = sources.map((s) => s.id);
  const partsRes = await pool.query(
    `SELECT id, source_id, part_index, part_label, page_range, start_page, end_page, size_bytes,
            gemini_document_name, status, error_message, (retry_data IS NOT NULL) AS can_split, created_at
     FROM bookly_source_parts
     WHERE source_id = ANY($1::int[])
     ORDER BY source_id ASC, start_page ASC, part_index ASC, id ASC`,
    [ids]
  );
  const bySource = new Map();
  for (const p of partsRes.rows) {
    if (!bySource.has(p.source_id)) bySource.set(p.source_id, []);
    bySource.get(p.source_id).push(p);
  }
  return sources.map((s) => ({
    ...s,
    parts: bySource.get(s.id) || [],
  }));
}

function extractQuizsparkMcqsBlock(rawText, defaultBook = '') {
  const regex = /```quizspark_mcqs\s*([\s\S]*?)```/i;
  const match = rawText.match(regex);
  if (!match) {
    return { cleanText: rawText.trim(), mcqs: null };
  }

  let parsed = null;
  try {
    parsed = JSON.parse(match[1].trim());
  } catch {
    return { cleanText: rawText.trim(), mcqs: null };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { cleanText: rawText.trim(), mcqs: null };
  }

  const mcqs = parsed.map((row, idx) => {
    const ans = String(row.correct_option || '').trim().toUpperCase();
    const item = {
      temp_id: `bookly_mcq_${Date.now()}_${idx}`,
      book: String(row.book || defaultBook || '').trim(),
      unit: String(row.unit || '').trim(),
      chapter: '',
      unit_topic: String(row.unit_topic || '').trim(),
      question_text: String(row.question_text || '').trim(),
      option_a: String(row.option_a || '').trim(),
      option_b: String(row.option_b || '').trim(),
      option_c: String(row.option_c || '').trim(),
      option_d: String(row.option_d || '').trim(),
      correct_option: ['A', 'B', 'C', 'D'].includes(ans) ? ans : '',
      explanation: String(row.explanation || '').trim(),
      tags: normalizeTags(row.tags, ['Book Question']),
    };
    item.warnings = validateMcqItem(item);
    return item;
  });

  const stripped = rawText.replace(regex, '').trim();
  const cleanText =
    stripped ||
    `Generated **${mcqs.length} MCQ${mcqs.length === 1 ? '' : 's'}** from your notebook sources — ready to review, save to Drafts, or publish.`;

  return { cleanText, mcqs };
}

function extractCitationsFromChunk(chunk) {
  const titles = new Set();
  const grounding = chunk?.candidates?.[0]?.groundingMetadata;
  const chunks = grounding?.groundingChunks || [];
  for (const gc of chunks) {
    const title = gc?.retrievedContext?.title || gc?.web?.title;
    if (title) titles.add(String(title).trim());
  }
  return [...titles];
}

// GET /api/bookly/status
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

// GET /api/bookly/notebooks
router.get('/notebooks', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT n.id, n.name, n.default_book, n.store_name, n.model_id, n.created_at, n.updated_at,
              a.name AS created_by_name,
              (SELECT COUNT(*)::int FROM bookly_sources s WHERE s.notebook_id = n.id) AS source_count,
              (SELECT COUNT(*)::int FROM bookly_sources s WHERE s.notebook_id = n.id AND s.status IN ('ready', 'partial')) AS ready_source_count,
              (SELECT COUNT(*)::int FROM bookly_messages m WHERE m.notebook_id = n.id) AS message_count
       FROM bookly_notebooks n
       LEFT JOIN admins a ON a.id = n.admin_id
       ORDER BY n.updated_at DESC
       LIMIT 100`
    );
    res.json({ notebooks: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookly/notebooks
router.post('/notebooks', async (req, res, next) => {
  try {
    if (!isAiConfigured()) {
      return res.status(400).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const name = String(req.body?.name || '').trim().slice(0, 200);
    const defaultBook = String(req.body?.default_book || '').trim().slice(0, 200);
    const requestedModel = String(req.body?.model_id || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ error: 'Notebook name is required.' });

    const ai = getAiClient();
    const storeName = await createGeminiFileSearchStore(ai, `QuizSpark - ${name}`);

    const models = await listModels();
    const modelId =
      requestedModel ||
      models.find((m) => m.is_default)?.model_id ||
      models[0]?.model_id ||
      'gemini-4-hydrogen';

    const { rows } = await pool.query(
      `INSERT INTO bookly_notebooks (admin_id, name, default_book, store_name, model_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, default_book, store_name, model_id, created_at, updated_at`,
      [req.admin.id, name, defaultBook || name, storeName, modelId]
    );

    res.status(201).json({
      notebook: {
        ...rows[0],
        source_count: 0,
        ready_source_count: 0,
        message_count: 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookly/notebooks/:id
router.get('/notebooks/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const nbRes = await pool.query(
      `SELECT id, name, default_book, store_name, model_id, created_at, updated_at
       FROM bookly_notebooks
       WHERE id = $1`,
      [id]
    );
    if (nbRes.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const [srcRes, msgRes] = await Promise.all([
      pool.query(
        `SELECT id, file_name, mime_type, size_bytes, part_count, gemini_document_name, status, error_message, created_at
         FROM bookly_sources
         WHERE notebook_id = $1
         ORDER BY id ASC`,
        [id]
      ),
      pool.query(
        `SELECT id, role, content, model_id, citations, mcqs, input_tokens, output_tokens, total_tokens, created_at
         FROM bookly_messages
         WHERE notebook_id = $1
         ORDER BY id ASC`,
        [id]
      ),
    ]);

    const sourcesWithParts = await attachPartsToSources(srcRes.rows);

    res.json({
      notebook: nbRes.rows[0],
      sources: sourcesWithParts,
      messages: msgRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/bookly/notebooks/:id
router.patch('/notebooks/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query(
      'SELECT id, name, default_book, model_id FROM bookly_notebooks WHERE id = $1',
      [id]
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const cur = existing.rows[0];
    const name = req.body?.name !== undefined ? String(req.body.name || '').trim().slice(0, 200) || cur.name : cur.name;
    const defaultBook =
      req.body?.default_book !== undefined ? String(req.body.default_book || '').trim().slice(0, 200) : cur.default_book;
    const modelId = req.body?.model_id !== undefined ? String(req.body.model_id || '').trim().slice(0, 120) : cur.model_id;

    const { rows } = await pool.query(
      `UPDATE bookly_notebooks SET name = $1, default_book = $2, model_id = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING id, name, default_book, store_name, model_id, created_at, updated_at`,
      [name, defaultBook, modelId, id]
    );
    res.json({ notebook: rows[0] });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/bookly/notebooks/:id
router.delete('/notebooks/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query(
      'SELECT id, store_name FROM bookly_notebooks WHERE id = $1',
      [id]
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const storeName = existing.rows[0].store_name;
    if (storeName && isAiConfigured()) {
      try {
        const ai = getAiClient();
        await ai.fileSearchStores.delete({ name: storeName, config: { force: true } });
      } catch {
        // Ignore remote cleanup errors so local delete still succeeds
      }
    }

    await pool.query('DELETE FROM bookly_notebooks WHERE id = $1', [id]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/bookly/notebooks/:id/messages — Clear continuous chat while keeping sources
router.delete('/notebooks/:id/messages', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query(
      'SELECT id FROM bookly_notebooks WHERE id = $1',
      [id]
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    await pool.query('DELETE FROM bookly_messages WHERE notebook_id = $1', [id]);
    await pool.query('UPDATE bookly_notebooks SET updated_at = NOW() WHERE id = $1', [id]);
    res.json({ cleared: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookly/notebooks/:id/sources — Upload & index a source (auto-splits PDFs > 10 MB into <= 10 MB parts)
router.post('/notebooks/:id/sources', uploadSource.single('file'), async (req, res, next) => {
  const tempPath = req.file?.path || '';
  let compressedPath = '';
  try {
    if (!isAiConfigured()) {
      return res.status(400).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const notebookId = Number(req.params.id);
    const nbRes = await pool.query(
      'SELECT id, name, store_name FROM bookly_notebooks WHERE id = $1',
      [notebookId]
    );
    if (nbRes.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Please select a file to upload.' });

    const mimeType = file.resolvedMimeType || resolveSourceMime(file) || 'application/octet-stream';
    let activeFilePath = file.path;

    // Auto-compress large PDFs (> 3 MB) with Ghostscript (144 DPI / 50% JPEG) before splitting
    if (mimeType === 'application/pdf' && (file.size || 0) > PDF_COMPRESS_THRESHOLD_BYTES) {
      const comp = await compressPdfWithGhostscript(file.path);
      if (comp.compressedPath) {
        compressedPath = comp.compressedPath;
        activeFilePath = comp.compressedPath;
      }
    }

    const fileBuffer = await fs.promises.readFile(activeFilePath);
    const totalSizeBytes = fileBuffer.length;

    const ai = getAiClient();
    let storeName = nbRes.rows[0].store_name;
    if (!storeName) {
      storeName = await createGeminiFileSearchStore(ai, `QuizSpark - ${nbRes.rows[0].name}`);
      await pool.query('UPDATE bookly_notebooks SET store_name = $1 WHERE id = $2', [storeName, notebookId]);
    }

    // Auto-split large PDFs (> 10 MB) into <= 10 MB chunks for reliable Gemini File Search indexing
    let pdfChunks = null;
    if (mimeType === 'application/pdf' && totalSizeBytes > PDF_SPLIT_THRESHOLD_BYTES) {
      try {
        const splitResult = await splitPdfUnderLimit(fileBuffer, PDF_CHUNK_MAX_BYTES);
        if (splitResult.length > 1) {
          pdfChunks = splitResult;
        }
      } catch (splitErr) {
        console.warn('[Bookly LM] PDF auto-split failed, falling back to single upload:', splitErr?.message);
      }
    }

    const partCount = pdfChunks ? pdfChunks.length : 1;
    const insRes = await pool.query(
      `INSERT INTO bookly_sources (notebook_id, file_name, mime_type, size_bytes, part_count, status)
       VALUES ($1, $2, $3, $4, $5, 'indexing')
       RETURNING id`,
      [notebookId, file.originalname, mimeType, totalSizeBytes, partCount]
    );
    const sourceId = insRes.rows[0].id;

    // Multi-part split PDF flow — return 202 immediately and index parts in the background
    if (pdfChunks && pdfChunks.length > 1) {
      const baseTitle = file.originalname.replace(/\.pdf$/i, '');
      const initialParts = [];
      const partJobs = [];

      for (const chunk of pdfChunks) {
        const partLabel = `Part ${chunk.partIndex}/${pdfChunks.length}`;
        const partIns = await pool.query(
          `INSERT INTO bookly_source_parts (source_id, part_index, part_label, page_range, start_page, end_page, size_bytes, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'indexing')
           RETURNING id, source_id, part_index, part_label, page_range, start_page, end_page, size_bytes, gemini_document_name, status, error_message, FALSE AS can_split, created_at`,
          [sourceId, chunk.partIndex, partLabel, chunk.pageRange, chunk.startPage || 1, chunk.endPage || 1, chunk.sizeBytes]
        );
        initialParts.push(partIns.rows[0]);
        partJobs.push({
          partId: partIns.rows[0].id,
          partLabel,
          pageRange: chunk.pageRange,
          bytes: chunk.bytes,
        });
      }

      const parentRowRes = await pool.query(
        `SELECT id, file_name, mime_type, size_bytes, part_count, gemini_document_name, status, error_message, created_at
         FROM bookly_sources WHERE id = $1`,
        [sourceId]
      );

      // Kick off background indexing so large textbooks never hit HTTP/proxy timeouts
      setImmediate(async () => {
        let readyCount = 0;
        let firstError = '';
        try {
          for (const job of partJobs) {
            // Stop if user deleted the source mid-indexing
            const stillExists = await pool.query('SELECT id FROM bookly_sources WHERE id = $1', [sourceId]);
            if (stillExists.rows.length === 0) break;

            try {
              const displayName = `${baseTitle} (${job.partLabel}, ${job.pageRange}).pdf`;
              const { docName } = await uploadBufferToStoreWithRetry(ai, {
                buffer: job.bytes,
                mimeType: 'application/pdf',
                displayName,
                storeName,
                customMetadata: [
                  { key: 'source_id', stringValue: String(sourceId) },
                  { key: 'part_id', stringValue: String(job.partId) },
                ],
              });

              await pool.query(
                `UPDATE bookly_source_parts
                 SET status = 'ready', gemini_document_name = $1, error_message = '', retry_data = NULL
                 WHERE id = $2`,
                [docName, job.partId]
              );
              readyCount += 1;
            } catch (partErr) {
              const cleanErr = formatGeminiError(partErr);
              if (!firstError) firstError = cleanErr;
              await pool.query(
                `UPDATE bookly_source_parts
                 SET status = 'error', error_message = $1, retry_data = $2
                 WHERE id = $3`,
                [cleanErr, job.bytes, job.partId]
              );
            }
            // Free chunk buffer reference after upload
            job.bytes = null;
          }

          const failedCount = partJobs.length - readyCount;
          let finalStatus = 'ready';
          let finalErr = '';
          if (readyCount === 0) {
            finalStatus = 'error';
            finalErr = firstError || 'All PDF parts failed to index.';
          } else if (failedCount > 0) {
            finalStatus = 'partial';
            finalErr = `${readyCount}/${partJobs.length} parts ready; ${failedCount} failed (${firstError})`;
          }

          await pool.query(
            `UPDATE bookly_sources SET status = $1, error_message = $2, part_count = $3 WHERE id = $4`,
            [finalStatus, finalErr, partJobs.length, sourceId]
          );
          await pool.query('UPDATE bookly_notebooks SET updated_at = NOW() WHERE id = $1', [notebookId]);
        } catch (bgErr) {
          await pool.query(
            `UPDATE bookly_sources SET status = 'error', error_message = $1 WHERE id = $2`,
            [formatGeminiError(bgErr), sourceId]
          ).catch(() => {});
        }
      });

      return res.status(202).json({
        source: { ...parentRowRes.rows[0], parts: initialParts },
        background: true,
      });
    }

    // Standard single-file upload flow
    try {
      const { docName } = await uploadBufferToStoreWithRetry(ai, {
        buffer: fileBuffer,
        mimeType,
        displayName: file.originalname,
        storeName,
        customMetadata: [{ key: 'source_id', stringValue: String(sourceId) }],
      });

      const updated = await pool.query(
        `UPDATE bookly_sources
         SET status = 'ready', gemini_document_name = $1, error_message = ''
         WHERE id = $2
         RETURNING id, file_name, mime_type, size_bytes, part_count, gemini_document_name, status, error_message, created_at`,
        [docName, sourceId]
      );
      await pool.query('UPDATE bookly_notebooks SET updated_at = NOW() WHERE id = $1', [notebookId]);

      res.status(201).json({ source: { ...updated.rows[0], parts: [] } });
    } catch (indexErr) {
      const cleanErr = formatGeminiError(indexErr);
      const errRow = await pool.query(
        `UPDATE bookly_sources SET status = 'error', error_message = $1 WHERE id = $2
         RETURNING id, file_name, mime_type, size_bytes, part_count, gemini_document_name, status, error_message, created_at`,
        [cleanErr, sourceId]
      );
      return res.status(500).json({ error: cleanErr, source: { ...errRow.rows[0], parts: [] } });
    }
  } catch (err) {
    next(err);
  } finally {
    if (tempPath) {
      fs.promises.unlink(tempPath).catch(() => {});
    }
    if (compressedPath) {
      fs.promises.unlink(compressedPath).catch(() => {});
    }
  }
});

// DELETE /api/bookly/notebooks/:id/sources/:sourceId — Delete source and all its parts from Gemini & DB
router.delete('/notebooks/:id/sources/:sourceId', async (req, res, next) => {
  try {
    const notebookId = Number(req.params.id);
    const sourceId = Number(req.params.sourceId);

    const nbRes = await pool.query(
      'SELECT id FROM bookly_notebooks WHERE id = $1',
      [notebookId]
    );
    if (nbRes.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const srcRes = await pool.query(
      'SELECT id, gemini_document_name FROM bookly_sources WHERE id = $1 AND notebook_id = $2',
      [sourceId, notebookId]
    );
    if (srcRes.rows.length === 0) return res.status(404).json({ error: 'Source not found.' });

    const partsRes = await pool.query(
      'SELECT gemini_document_name FROM bookly_source_parts WHERE source_id = $1',
      [sourceId]
    );

    const docNames = [
      srcRes.rows[0].gemini_document_name,
      ...partsRes.rows.map((p) => p.gemini_document_name),
    ].filter(Boolean);

    if (docNames.length > 0 && isAiConfigured()) {
      const ai = getAiClient();
      for (const docName of docNames) {
        try {
          await ai.fileSearchStores.documents.delete({ name: docName, config: { force: true } });
        } catch {
          // Ignore remote document cleanup error
        }
      }
    }

    await pool.query('DELETE FROM bookly_sources WHERE id = $1 AND notebook_id = $2', [sourceId, notebookId]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/bookly/notebooks/:id/sources/:sourceId/parts/:partId — Delete a single split part
router.delete('/notebooks/:id/sources/:sourceId/parts/:partId', async (req, res, next) => {
  try {
    const notebookId = Number(req.params.id);
    const sourceId = Number(req.params.sourceId);
    const partId = Number(req.params.partId);

    const nbRes = await pool.query(
      'SELECT id FROM bookly_notebooks WHERE id = $1',
      [notebookId]
    );
    if (nbRes.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const partRes = await pool.query(
      `SELECT p.id, p.gemini_document_name
       FROM bookly_source_parts p
       JOIN bookly_sources s ON s.id = p.source_id
       WHERE p.id = $1 AND p.source_id = $2 AND s.notebook_id = $3`,
      [partId, sourceId, notebookId]
    );
    if (partRes.rows.length === 0) return res.status(404).json({ error: 'Source part not found.' });

    const docName = partRes.rows[0].gemini_document_name;
    if (docName && isAiConfigured()) {
      try {
        const ai = getAiClient();
        await ai.fileSearchStores.documents.delete({ name: docName, config: { force: true } });
      } catch {
        // Ignore remote cleanup error
      }
    }

    await pool.query('DELETE FROM bookly_source_parts WHERE id = $1', [partId]);

    // Recalculate parent source status & count (or delete parent if no parts left)
    const remaining = await pool.query(
      `SELECT id, status, size_bytes, error_message FROM bookly_source_parts WHERE source_id = $1 ORDER BY part_index ASC`,
      [sourceId]
    );
    if (remaining.rows.length === 0) {
      await pool.query('DELETE FROM bookly_sources WHERE id = $1', [sourceId]);
      return res.json({ deleted: true, parent_deleted: true });
    }

    const readyParts = remaining.rows.filter((r) => r.status === 'ready').length;
    const failedParts = remaining.rows.filter((r) => r.status === 'error');
    const totalBytes = remaining.rows.reduce((sum, r) => sum + Number(r.size_bytes || 0), 0);
    const nextStatus = readyParts === remaining.rows.length ? 'ready' : readyParts > 0 ? 'partial' : 'error';
    const nextErr =
      nextStatus === 'ready'
        ? ''
        : failedParts[0]?.error_message || `${readyParts}/${remaining.rows.length} parts ready.`;

    await pool.query(
      `UPDATE bookly_sources SET part_count = $1, size_bytes = $2, status = $3, error_message = $4 WHERE id = $5`,
      [remaining.rows.length, totalBytes, nextStatus, nextErr, sourceId]
    );

    res.json({ deleted: true, parent_deleted: false });
  } catch (err) {
    next(err);
  }
});


// POST /api/bookly/notebooks/:id/sources/:sourceId/parts/:partId/split — Split a failed part in half (Part 9a / 9b) & re-index in background
router.post('/notebooks/:id/sources/:sourceId/parts/:partId/split', async (req, res, next) => {
  try {
    if (!isAiConfigured()) {
      return res.status(400).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const notebookId = Number(req.params.id);
    const sourceId = Number(req.params.sourceId);
    const partId = Number(req.params.partId);

    const nbRes = await pool.query('SELECT id, name, store_name FROM bookly_notebooks WHERE id = $1', [notebookId]);
    if (nbRes.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });
    const notebook = nbRes.rows[0];

    const partRes = await pool.query(
      `SELECT p.id, p.part_index, p.part_label, p.page_range, p.start_page, p.end_page, p.retry_data,
              s.file_name
       FROM bookly_source_parts p
       JOIN bookly_sources s ON s.id = p.source_id
       WHERE p.id = $1 AND p.source_id = $2 AND s.notebook_id = $3`,
      [partId, sourceId, notebookId]
    );
    if (partRes.rows.length === 0) return res.status(404).json({ error: 'Source part not found.' });
    const part = partRes.rows[0];

    if (!part.retry_data || part.retry_data.length === 0) {
      return res.status(400).json({
        error: 'Saved chunk data is not available for this older failed part. Re-upload the PDF once to enable 1-tap Split.',
      });
    }

    const ai = getAiClient();
    const baseTitle = String(part.file_name || 'source').replace(/\.pdf$/i, '');
    const srcDoc = await PDFDocument.load(part.retry_data, { ignoreEncryption: true });
    const pageCount = srcDoc.getPageCount();

    const jobs = [];
    if (pageCount >= 2) {
      const mid = Math.ceil(pageCount / 2);
      const [labelA, labelB] = makeSplitChildLabels(part.part_label);
      const startPage = Number(part.start_page || 1);
      const endPage = Number(part.end_page || startPage + pageCount - 1);

      const halves = [
        {
          label: labelA,
          indices: Array.from({ length: mid }, (_, i) => i),
          fromPage: startPage,
          toPage: startPage + mid - 1,
        },
        {
          label: labelB,
          indices: Array.from({ length: pageCount - mid }, (_, i) => mid + i),
          fromPage: startPage + mid,
          toPage: endPage,
        },
      ];

      // Replace the failed part with its 2 smaller halves in exact page order
      await pool.query('DELETE FROM bookly_source_parts WHERE id = $1', [partId]);

      for (const h of halves) {
        const subDoc = await PDFDocument.create();
        const copied = await subDoc.copyPages(srcDoc, h.indices);
        for (const page of copied) subDoc.addPage(page);
        const bytes = Buffer.from(await subDoc.save());
        const pageRange = h.fromPage === h.toPage ? `p. ${h.fromPage}` : `pp. ${h.fromPage}-${h.toPage}`;

        const ins = await pool.query(
          `INSERT INTO bookly_source_parts (source_id, part_index, part_label, page_range, start_page, end_page, size_bytes, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'indexing')
           RETURNING id`,
          [sourceId, part.part_index, h.label, pageRange, h.fromPage, h.toPage, bytes.length]
        );
        jobs.push({
          partId: ins.rows[0].id,
          partLabel: h.label,
          pageRange,
          bytes,
        });
      }
    } else {
      // Single-page chunk cannot be halved further — re-index it directly
      await pool.query(
        `UPDATE bookly_source_parts SET status = 'indexing', error_message = '' WHERE id = $1`,
        [partId]
      );
      jobs.push({
        partId,
        partLabel: part.part_label,
        pageRange: part.page_range,
        bytes: Buffer.from(part.retry_data),
      });
    }

    await recalculateSourceStatus(sourceId);

    setImmediate(async () => {
      try {
        for (const job of jobs) {
          const stillExists = await pool.query('SELECT id FROM bookly_sources WHERE id = $1', [sourceId]);
          if (stillExists.rows.length === 0) break;

          try {
            const displayName = `${baseTitle} (${job.partLabel}, ${job.pageRange}).pdf`;
            const { docName } = await uploadBufferToStoreWithRetry(ai, {
              buffer: job.bytes,
              mimeType: 'application/pdf',
              displayName,
              storeName: notebook.store_name,
              customMetadata: [
                { key: 'source_id', stringValue: String(sourceId) },
                { key: 'part_id', stringValue: String(job.partId) },
              ],
            });
            await pool.query(
              `UPDATE bookly_source_parts
               SET status = 'ready', gemini_document_name = $1, error_message = '', retry_data = NULL
               WHERE id = $2`,
              [docName, job.partId]
            );
          } catch (halfErr) {
            const cleanErr = formatGeminiError(halfErr);
            await pool.query(
              `UPDATE bookly_source_parts
               SET status = 'error', error_message = $1, retry_data = $2
               WHERE id = $3`,
              [cleanErr, job.bytes, job.partId]
            );
          }
          job.bytes = null;
        }
        await recalculateSourceStatus(sourceId);
        await pool.query('UPDATE bookly_notebooks SET updated_at = NOW() WHERE id = $1', [notebookId]);
      } catch {
        await recalculateSourceStatus(sourceId).catch(() => {});
      }
    });

    res.status(202).json({ splitting: true, parts_created: jobs.length });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookly/notebooks/:id/chat/stream — Continuous Grounded Chat + Inline MCQ Generation Pipeline
router.post('/notebooks/:id/chat/stream', async (req, res) => {
  if (!isAiConfigured()) {
    return res.status(400).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  const notebookId = Number(req.params.id);
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Enter a message.' });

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
    const nbRes = await pool.query(
      `SELECT id, name, default_book, store_name, model_id
       FROM bookly_notebooks
       WHERE id = $1`,
      [notebookId]
    );
    if (nbRes.rows.length === 0) return res.status(404).json({ error: 'Notebook not found.' });

    const notebook = nbRes.rows[0];
    const srcRes = await pool.query(
      `SELECT id, file_name, status, part_count
       FROM bookly_sources
       WHERE notebook_id = $1 AND status IN ('ready', 'partial')
       ORDER BY id ASC`,
      [notebookId]
    );
    if (srcRes.rows.length === 0 || !notebook.store_name) {
      return res.status(400).json({ error: 'Upload at least one ready source file to this notebook before chatting.' });
    }

    const readySources = await attachPartsToSources(srcRes.rows);

    // Optional source / part selection filtering via Gemini File Search metadataFilter
    const selectionActive = Boolean(req.body?.selection_active);
    const reqSourceIds = Array.isArray(req.body?.selected_source_ids)
      ? req.body.selected_source_ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    const reqPartIds = Array.isArray(req.body?.selected_part_ids)
      ? req.body.selected_part_ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)
      : [];

    if (selectionActive && reqSourceIds.length === 0 && reqPartIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one source or part in the Sources panel to ground your chat.' });
    }

    let metadataFilter = '';
    let activeSourceDescriptions = readySources.map((r) => r.file_name);

    if (selectionActive) {
      const validSourceSet = new Set(readySources.map((s) => s.id));
      const validPartMap = new Map();
      for (const s of readySources) {
        for (const p of s.parts || []) {
          if (p.status === 'ready') validPartMap.set(p.id, { source: s, part: p });
        }
      }

      const clauses = [];
      const descList = [];
      const addedSourceIds = new Set();

      for (const sid of reqSourceIds) {
        if (!validSourceSet.has(sid)) continue;
        clauses.push(`source_id="${sid}"`);
        addedSourceIds.add(sid);
        const sObj = readySources.find((x) => x.id === sid);
        if (sObj) descList.push(sObj.file_name);
      }
      for (const pid of reqPartIds) {
        const entry = validPartMap.get(pid);
        if (!entry || addedSourceIds.has(entry.source.id)) continue;
        clauses.push(`part_id="${pid}"`);
        descList.push(`${entry.source.file_name} (${entry.part.part_label}, ${entry.part.page_range})`);
      }

      if (clauses.length > 0) {
        metadataFilter = clauses.join(' OR ');
        activeSourceDescriptions = descList;
      }
    }

    const models = await listModels();
    const requestedModel = String(req.body?.model || '').trim();
    const selectedModel =
      requestedModel ||
      notebook.model_id ||
      models.find((m) => m.is_default)?.model_id ||
      models[0]?.model_id ||
      'gemini-4-hydrogen';

    const rawThinking = String(req.body?.thinking_level || 'low').trim().toUpperCase();
    const thinkingLevel = ['LOW', 'MEDIUM', 'HIGH'].includes(rawThinking) ? rawThinking : 'LOW';

    // Load last 40 messages from this notebook's continuous chat
    const prevMsgsRes = await pool.query(
      `SELECT role, content
       FROM bookly_messages
       WHERE notebook_id = $1 AND TRIM(content) <> ''
       ORDER BY id DESC
       LIMIT 40`,
      [notebookId]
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

    // Save user message immediately
    await pool.query(
      `INSERT INTO bookly_messages (notebook_id, role, content, model_id)
       VALUES ($1, 'user', $2, $3)`,
      [notebookId, message, selectedModel]
    );

    const sourceNames = activeSourceDescriptions.join(', ');
    const defaultBookLabel = notebook.default_book || notebook.name;
    const systemInstruction = `You are Bookly LM, a source-grounded study and MCQ assistant inside QuizSpark for the notebook "${notebook.name}".
Active selected sources: ${sourceNames}.
Always ground your answers, explanations, and MCQs strictly in the active selected notebook sources using the File Search tool. Cite the source file names naturally when relevant. Use clean Markdown and LaTeX math ($...$ / $$...$$) when helpful.

CRITICAL MCQ CREATION RULE:
Whenever the user asks you to create, generate, make, or extract MCQs / multiple-choice questions / quiz questions:
1. Write a brief 1-sentence intro (optional).
2. Output a single fenced JSON block tagged EXACTLY \`\`\`quizspark_mcqs containing a JSON array of MCQ objects with this exact schema:
\`\`\`quizspark_mcqs
[
  {
    "book": "${defaultBookLabel}",
    "unit": "Unit name from the syllabus/book",
    "unit_topic": "Specific topic name",
    "question_text": "Full question without leading numbering",
    "option_a": "Option A text without A)",
    "option_b": "Option B text without B)",
    "option_c": "Option C text without C)",
    "option_d": "Option D text without D)",
    "correct_option": "A",
    "explanation": "Concise 1-2 sentence explanation grounded in the book",
    "tags": ["Book Question"]
  }
]
\`\`\`
3. Do NOT include a "chapter" field — use only "book", "unit", and "unit_topic".
4. Do NOT duplicate the MCQs in plain text outside the \`\`\`quizspark_mcqs block.
If the user is NOT asking for MCQs (e.g. asking for an explanation, summary, or syllabus breakdown), reply normally in clean Markdown without any \`\`\`quizspark_mcqs block.`;

    // Begin SSE stream
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sendEvent({ type: 'meta', notebook_id: notebookId, model: selectedModel });

    const ai = getAiClient();
    const contents = [...history, { role: 'user', parts: [{ text: message }] }];
    const fileSearchTool = {
      fileSearchStoreNames: [notebook.store_name],
      ...(metadataFilter ? { metadataFilter } : {}),
    };
    const baseConfig = {
      systemInstruction,
      tools: [{ fileSearch: fileSearchTool }],
    };

    let fullText = '';
    let usageMeta = {};
    const citationsSet = new Set();

    const consumeStream = async (cfg) => {
      const stream = await ai.models.generateContentStream({
        model: selectedModel,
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
        if (chunk.usageMetadata) usageMeta = chunk.usageMetadata;
        for (const c of extractCitationsFromChunk(chunk)) citationsSet.add(c);
      }
    };

    try {
      await consumeStream({
        ...baseConfig,
        thinkingConfig: { thinkingLevel },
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

    const { cleanText, mcqs } = extractQuizsparkMcqsBlock(fullText, defaultBookLabel);
    const finalReply = cleanText || '(No response text returned)';
    const citations = [...citationsSet];
    const inputTokens = Number(usageMeta.promptTokenCount || 0);
    const outputTokens = Number(usageMeta.candidatesTokenCount || 0);
    const totalTokens = Number(usageMeta.totalTokenCount || inputTokens + outputTokens);

    await pool.query(
      `INSERT INTO bookly_messages (notebook_id, role, content, model_id, citations, mcqs, input_tokens, output_tokens, total_tokens)
       VALUES ($1, 'model', $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)`,
      [
        notebookId,
        finalReply,
        selectedModel,
        JSON.stringify(citations),
        mcqs ? JSON.stringify(mcqs) : null,
        inputTokens,
        outputTokens,
        totalTokens,
      ]
    );
    await pool.query('UPDATE bookly_notebooks SET model_id = $1, updated_at = NOW() WHERE id = $2', [
      selectedModel,
      notebookId,
    ]);

    sendEvent({
      type: 'done',
      notebook_id: notebookId,
      model: selectedModel,
      reply: finalReply,
      citations,
      mcqs,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens },
    });
    res.end();
  } catch (err) {
    const cleanErr = formatGeminiError(err);
    if (!res.headersSent) {
      const status = err?.status || err?.statusCode || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: cleanErr,
      });
    }
    sendEvent({ type: 'error', error: cleanErr });
    if (!res.writableEnded) res.end();
  }
});

module.exports = router;
