const express = require('express');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const { pool } = require('../db');
const { requireAdmin, requirePermission, requireAnyPermission } = require('../middleware/auth');
const { AI_GENERATION_PROMPT, normalizeTags, parseMcqText } = require('../utils/regexParser');
const { extractMcqsWithAI } = require('../utils/aiExtractor');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 10 },
});

function sampleIds(ids, count) {
  const arr = [...ids];
  const target = Math.min(count, arr.length);
  for (let i = 0; i < target; i++) {
    const j = i + Math.floor(Math.random() * (arr.length - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, target);
}

function buildFilterWhere({ book, unit, chapter, unit_topic, tags, excludeIds = [] }) {
  const conditions = [`status = 'published'`];
  const params = [];

  if (book && book !== 'ALL') {
    params.push(String(book));
    conditions.push(`book = $${params.length}`);
  }
  if (unit && unit !== 'ALL') {
    params.push(String(unit));
    conditions.push(`unit = $${params.length}`);
  }
  if (chapter && chapter !== 'ALL') {
    params.push(String(chapter));
    conditions.push(`chapter = $${params.length}`);
  }
  if (unit_topic && unit_topic !== 'ALL') {
    params.push(String(unit_topic));
    conditions.push(`unit_topic = $${params.length}`);
  }

  // Multi-tag filter using GIN-indexed array overlap (tags && ARRAY[...])
  const tagList = Array.isArray(tags)
    ? tags.map((t) => String(t).trim()).filter((t) => t && t !== 'ALL')
    : String(tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t && t !== 'ALL');

  if (tagList.length > 0) {
    params.push(tagList);
    conditions.push(`tags && $${params.length}::text[]`);
  }

  if (excludeIds.length > 0) {
    params.push(excludeIds);
    conditions.push(`NOT (id = ANY($${params.length}::int[]))`);
  }

  return { whereClause: conditions.join(' AND '), params };
}

// GET /api/mcqs/meta — Books, Units, Chapters, Topics, Tags (merged from DB + Admin Taxonomy)
router.get('/meta', async (_req, res, next) => {
  try {
    const [totalRes, booksRes, unitsRes, chaptersRes, topicsRes, mcqTagsRes, taxRes, dummyRes, combosRes, draftCombosRes, allCombosRes] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total FROM mcqs WHERE status = 'published'`),
      pool.query(`SELECT book AS name, COUNT(*)::int AS count FROM mcqs WHERE status = 'published' AND TRIM(book) <> '' GROUP BY book ORDER BY book ASC`),
      pool.query(`SELECT unit AS name, COUNT(*)::int AS count FROM mcqs WHERE status = 'published' AND TRIM(unit) <> '' GROUP BY unit ORDER BY unit ASC`),
      pool.query(`SELECT chapter AS name, COUNT(*)::int AS count FROM mcqs WHERE status = 'published' AND TRIM(chapter) <> '' GROUP BY chapter ORDER BY chapter ASC`),
      pool.query(`SELECT unit_topic AS name, COUNT(*)::int AS count FROM mcqs WHERE status = 'published' AND TRIM(unit_topic) <> '' GROUP BY unit_topic ORDER BY unit_topic ASC`),
      pool.query(`SELECT DISTINCT UNNEST(tags) AS name FROM mcqs WHERE status = 'published' ORDER BY name ASC`),
      pool.query(`SELECT id, kind, name FROM taxonomy ORDER BY kind ASC, name ASC`),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM mcqs WHERE book IN ('World Studies Vol. 1', 'Core Sciences Vol. 1', 'Computing Handbook')`),
      pool.query(`SELECT book, unit, chapter, unit_topic, COUNT(*)::int AS count FROM mcqs WHERE status = 'published' GROUP BY book, unit, chapter, unit_topic`),
      pool.query(`SELECT book, unit, chapter, unit_topic, COUNT(*)::int AS count FROM mcqs WHERE status = 'draft' GROUP BY book, unit, chapter, unit_topic`),
      pool.query(`SELECT book, unit, chapter, unit_topic, COUNT(*)::int AS count FROM mcqs GROUP BY book, unit, chapter, unit_topic`),
    ]);

    const mergeWithTaxonomy = (countsRows, kind) => {
      const map = new Map(countsRows.map((r) => [r.name, r.count]));
      for (const t of taxRes.rows) {
        if (t.kind === kind && !map.has(t.name)) {
          map.set(t.name, 0);
        }
      }
      return [...map.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name));
    };

    const tagSet = new Set(['Past Paper', 'General', 'Book Question']);
    mcqTagsRes.rows.forEach((r) => r.name && tagSet.add(r.name));
    taxRes.rows.filter((t) => t.kind === 'tag').forEach((t) => tagSet.add(t.name));

    res.json({
      total_mcqs: totalRes.rows[0].total,
      books: mergeWithTaxonomy(booksRes.rows, 'book'),
      units: mergeWithTaxonomy(unitsRes.rows, 'unit'),
      chapters: mergeWithTaxonomy(chaptersRes.rows, 'chapter'),
      topics: mergeWithTaxonomy(topicsRes.rows, 'topic'),
      combinations: combosRes.rows,
      draft_combinations: draftCombosRes.rows,
      all_combinations: allCombosRes.rows,
      tags: [...tagSet].sort((a, b) => a.localeCompare(b)),
      taxonomy: taxRes.rows,
      has_dummy_data: (dummyRes.rows[0]?.cnt || 0) > 0,
      ai_prompt: AI_GENERATION_PROMPT,
      ai_extractor_enabled: Boolean(process.env.GEMINI_API_KEY),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/mcqs/count — Fast live bank count for selected filters (shown on Practice & Test setup screens)
router.get('/count', async (req, res, next) => {
  try {
    const { book, unit, chapter, unit_topic, tags } = req.query;
    const { whereClause, params } = buildFilterWhere({ book, unit, chapter, unit_topic, tags });
    const countRes = await pool.query(`SELECT COUNT(*)::int AS count FROM mcqs WHERE ${whereClause}`, params);
    res.json({ count: countRes.rows[0].count });
  } catch (err) {
    next(err);
  }
});

// GET /api/mcqs/practice — Fast 50k-safe indexed ID sampling supporting Book/Unit/Chapter/Topic + Multi-Tags + ALL
router.get('/practice', async (req, res, next) => {
  try {
    const { book, unit, chapter, unit_topic, tags, tag, limit = '20', exclude = '' } = req.query;
    const excludeIds = String(exclude)
      .split(',')
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n > 0);

    const effectiveTags = tags || tag || '';
    const { whereClause, params } = buildFilterWhere({
      book,
      unit,
      chapter,
      unit_topic,
      tags: effectiveTags,
      excludeIds,
    });

    const idRes = await pool.query(`SELECT id FROM mcqs WHERE ${whereClause}`, params);
    const allIds = idRes.rows.map((r) => r.id);

    if (allIds.length === 0) {
      return res.json({ mcqs: [], total_matching: 0 });
    }

    const requestedLimit =
      String(limit).toUpperCase() === 'ALL'
        ? Math.min(allIds.length, 500)
        : Math.min(Math.max(Number(limit) || 20, 1), 500);

    const pickedIds = sampleIds(allIds, requestedLimit);
    const mcqRes = await pool.query(
      `SELECT id, book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, tags
       FROM mcqs WHERE id = ANY($1::int[])`,
      [pickedIds]
    );

    const byId = new Map(mcqRes.rows.map((m) => [m.id, m]));
    const ordered = pickedIds.map((id) => byId.get(id)).filter(Boolean);

    res.json({ mcqs: ordered, total_matching: allIds.length });
  } catch (err) {
    next(err);
  }
});

// POST /api/mcqs/practice/answer — Submit single practice answer & update live streak
router.post('/practice/answer', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const token = req.headers['x-learner-token'];
    const { mcq_id, selected_option } = req.body || {};
    const opt = String(selected_option || '').toUpperCase();

    if (!token) return res.status(401).json({ error: 'Learner profile required.' });
    if (!mcq_id || !['A', 'B', 'C', 'D'].includes(opt)) {
      return res.status(400).json({ error: 'Valid mcq_id and selected_option (A-D) are required.' });
    }

    await client.query('BEGIN');

    const learnerRes = await client.query(
      'SELECT id, current_streak, best_streak FROM learners WHERE session_token = $1 FOR UPDATE',
      [String(token)]
    );
    if (learnerRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Learner profile not found.' });
    }
    const learner = learnerRes.rows[0];

    const mcqRes = await client.query(
      'SELECT id, correct_option, explanation FROM mcqs WHERE id = $1',
      [Number(mcq_id)]
    );
    if (mcqRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'MCQ not found.' });
    }
    const mcq = mcqRes.rows[0];
    const isCorrect = mcq.correct_option === opt;

    const newStreak = isCorrect ? learner.current_streak + 1 : 0;
    const newBest = Math.max(learner.best_streak, newStreak);

    await client.query(
      `INSERT INTO learner_answers (learner_id, mcq_id, selected_option, is_correct)
       VALUES ($1, $2, $3, $4)`,
      [learner.id, mcq.id, opt, isCorrect]
    );

    await client.query(
      `UPDATE learners
       SET current_streak = $1, best_streak = $2, last_active_at = NOW()
       WHERE id = $3`,
      [newStreak, newBest, learner.id]
    );

    const totalsRes = await client.query(
      `SELECT
         COUNT(*)::int AS total_attempted,
         COALESCE(SUM(CASE WHEN is_correct THEN 1 ELSE 0 END), 0)::int AS total_right
       FROM learner_answers WHERE learner_id = $1`,
      [learner.id]
    );

    await client.query('COMMIT');

    res.json({
      is_correct: isCorrect,
      correct_option: mcq.correct_option,
      explanation: mcq.explanation,
      current_streak: newStreak,
      best_streak: newBest,
      total_attempted: totalsRes.rows[0].total_attempted,
      total_right: totalsRes.rows[0].total_right,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// ADMIN TAXONOMY MANAGEMENT (Unlimited Books, Units, Chapters, Topics, Tags)
router.get('/taxonomy', requireAdmin, requireAnyPermission('can_upload', 'can_manage_bank'), async (_req, res, next) => {
  try {
    const [taxRes, booksRes, unitsRes, chaptersRes, topicsRes, tagsRes, dummyRes] = await Promise.all([
      pool.query('SELECT id, kind, name, created_at FROM taxonomy ORDER BY kind ASC, name ASC'),
      pool.query(`SELECT book AS name, COUNT(*)::int AS mcq_count FROM mcqs WHERE TRIM(book) <> '' GROUP BY book`),
      pool.query(`SELECT unit AS name, COUNT(*)::int AS mcq_count FROM mcqs WHERE TRIM(unit) <> '' GROUP BY unit`),
      pool.query(`SELECT chapter AS name, COUNT(*)::int AS mcq_count FROM mcqs WHERE TRIM(chapter) <> '' GROUP BY chapter`),
      pool.query(`SELECT unit_topic AS name, COUNT(*)::int AS mcq_count FROM mcqs WHERE TRIM(unit_topic) <> '' GROUP BY unit_topic`),
      pool.query(`SELECT t AS name, COUNT(*)::int AS mcq_count FROM mcqs, UNNEST(tags) AS t WHERE TRIM(t) <> '' GROUP BY t`),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM mcqs WHERE book IN ('World Studies Vol. 1', 'Core Sciences Vol. 1', 'Computing Handbook')`),
    ]);

    const mcqCountsByKind = {
      book: new Map(booksRes.rows.map((r) => [r.name, r.mcq_count])),
      unit: new Map(unitsRes.rows.map((r) => [r.name, r.mcq_count])),
      chapter: new Map(chaptersRes.rows.map((r) => [r.name, r.mcq_count])),
      topic: new Map(topicsRes.rows.map((r) => [r.name, r.mcq_count])),
      tag: new Map(tagsRes.rows.map((r) => [r.name, r.mcq_count])),
    };

    const merged = [];
    const seen = new Set();

    for (const row of taxRes.rows) {
      const key = `${row.kind}::${row.name}`;
      seen.add(key);
      merged.push({
        id: row.id,
        kind: row.kind,
        name: row.name,
        mcq_count: mcqCountsByKind[row.kind]?.get(row.name) || 0,
        created_at: row.created_at,
      });
    }

    for (const [kind, map] of Object.entries(mcqCountsByKind)) {
      for (const [name, mcq_count] of map.entries()) {
        const key = `${kind}::${name}`;
        if (!seen.has(key)) {
          merged.push({
            id: null,
            kind,
            name,
            mcq_count,
            created_at: null,
          });
        }
      }
    }

    merged.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

    res.json({
      items: merged,
      has_dummy_data: (dummyRes.rows[0]?.cnt || 0) > 0,
      dummy_count: dummyRes.rows[0]?.cnt || 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/taxonomy', requireAdmin, requirePermission('can_manage_bank'), async (req, res, next) => {
  try {
    const { kind, name } = req.body || {};
    const validKinds = ['book', 'unit', 'chapter', 'topic', 'tag'];
    const cleanName = String(name || '').trim();
    if (!validKinds.includes(kind) || !cleanName) {
      return res.status(400).json({ error: 'Valid category type and name are required.' });
    }
    const { rows } = await pool.query(
      `INSERT INTO taxonomy (kind, name)
       VALUES ($1, $2)
       ON CONFLICT (kind, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, kind, name, created_at`,
      [kind, cleanName]
    );
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Delete any Book, Unit, Chapter, Topic, or Tag (whether in taxonomy table, on MCQs, or both)
router.post('/taxonomy/delete', requireAdmin, requirePermission('can_manage_bank'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind, name, delete_mcqs = false } = req.body || {};
    const colMap = {
      book: 'book',
      unit: 'unit',
      chapter: 'chapter',
      topic: 'unit_topic',
    };
    const cleanName = String(name || '').trim();
    if (!['book', 'unit', 'chapter', 'topic', 'tag'].includes(kind) || !cleanName) {
      return res.status(400).json({ error: 'Valid kind and name are required.' });
    }

    await client.query('BEGIN');
    await client.query('DELETE FROM taxonomy WHERE kind = $1 AND LOWER(name) = LOWER($2)', [kind, cleanName]);

    let affectedMcqs = 0;
    if (kind === 'tag') {
      const r = await client.query(
        `UPDATE mcqs SET tags = array_remove(tags, $1) WHERE $1 = ANY(tags)`,
        [cleanName]
      );
      affectedMcqs = r.rowCount;
    } else {
      const col = colMap[kind];
      if (delete_mcqs) {
        const r = await client.query(`DELETE FROM mcqs WHERE ${col} = $1`, [cleanName]);
        affectedMcqs = r.rowCount;
      } else {
        const r = await client.query(`UPDATE mcqs SET ${col} = '' WHERE ${col} = $1`, [cleanName]);
        affectedMcqs = r.rowCount;
      }
    }

    await client.query(
      `INSERT INTO app_settings (key, value) VALUES ('initial_seed_done', 'true') ON CONFLICT (key) DO NOTHING`
    );
    await client.query('COMMIT');
    res.json({ deleted: true, affected_mcqs: affectedMcqs });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// One-click removal of initial seeded dummy MCQs + dummy taxonomy entries
router.post('/clear-dummy', requireAdmin, requirePermission('can_manage_bank'), async (_req, res, next) => {
  const client = await pool.connect();
  try {
    const dummyBooks = ['World Studies Vol. 1', 'Core Sciences Vol. 1', 'Computing Handbook'];
    await client.query('BEGIN');
    const delMcqs = await client.query(`DELETE FROM mcqs WHERE book = ANY($1::text[])`, [dummyBooks]);
    await client.query(
      `DELETE FROM taxonomy WHERE name = ANY($1::text[])`,
      [dummyBooks]
    );
    await client.query(
      `INSERT INTO app_settings (key, value) VALUES ('initial_seed_done', 'true') ON CONFLICT (key) DO NOTHING`
    );
    await client.query('COMMIT');
    res.json({ cleared: true, deleted_mcqs: delMcqs.rowCount });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

router.delete('/taxonomy/:id', requireAdmin, requirePermission('can_manage_bank'), async (req, res, next) => {
  try {
    const { rows } = await pool.query('DELETE FROM taxonomy WHERE id = $1 RETURNING kind, name', [Number(req.params.id)]);
    if (rows.length > 0) {
      const { kind, name } = rows[0];
      const colMap = { book: 'book', unit: 'unit', chapter: 'chapter', topic: 'unit_topic' };
      if (kind === 'tag') {
        await pool.query('UPDATE mcqs SET tags = array_remove(tags, $1) WHERE $1 = ANY(tags)', [name]);
      } else if (colMap[kind]) {
        await pool.query(`UPDATE mcqs SET ${colMap[kind]} = '' WHERE ${colMap[kind]} = $1`, [name]);
      }
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/mcqs/parse-text
router.post('/parse-text', requireAdmin, requirePermission('can_upload'), (req, res) => {
  const { text, default_book, default_unit, default_chapter, default_topic, default_tags } = req.body || {};
  const parsed = parseMcqText(text, {
    book: default_book,
    unit: default_unit,
    chapter: default_chapter,
    unit_topic: default_topic,
    tags: default_tags,
  });
  res.json(parsed);
});

// POST /api/mcqs/parse-pdf
router.post('/parse-pdf', requireAdmin, requirePermission('can_upload'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Please upload a PDF file.' });
    const useAI = req.body.use_ai === 'true' || req.body.use_ai === true;
    const defaults = {
      book: req.body.default_book || 'General Book',
      unit: req.body.default_unit || 'General Unit',
      chapter: req.body.default_chapter || 'General',
      unit_topic: req.body.default_topic || 'General',
      tags: req.body.default_tags ? String(req.body.default_tags).split(',') : ['General'],
    };

    if (useAI) {
      const items = await extractMcqsWithAI([req.file], defaults);
      return res.json({ parser_used: 'gemini_ai_pdf', items });
    }

    const pdfData = await pdfParse(req.file.buffer);
    const parsed = parseMcqText(pdfData.text || '', defaults);
    res.json({
      parser_used: `pdf_text_${parsed.parser_used}`,
      extracted_chars: (pdfData.text || '').length,
      items: parsed.items,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/mcqs/parse-images
router.post('/parse-images', requireAdmin, requirePermission('can_upload'), upload.array('files', 10), async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'Please upload at least one image.' });
    }
    const defaults = {
      book: req.body.default_book || 'General Book',
      unit: req.body.default_unit || 'General Unit',
      chapter: req.body.default_chapter || 'General',
      unit_topic: req.body.default_topic || 'General',
      tags: req.body.default_tags ? String(req.body.default_tags).split(',') : ['General'],
    };

    const items = await extractMcqsWithAI(req.files, defaults);
    res.json({ parser_used: 'gemini_ai_images', items });
  } catch (err) {
    next(err);
  }
});

// POST /api/mcqs/bulk-save (Batched 500-row Postgres transaction; supports 'published' or 'draft')
router.post('/bulk-save', requireAdmin, requireAnyPermission('can_upload', 'can_manage_bank'), async (req, res, next) => {
  const { items, status = 'published' } = req.body || {};
  const targetStatus = status === 'draft' ? 'draft' : 'published';

  if (targetStatus === 'published' && !req.admin.is_super_admin && !req.admin.can_manage_bank) {
    return res.status(403).json({
      error: "Access denied: missing 'can_manage_bank' permission to publish directly. Save as draft instead.",
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No verified MCQs provided to save.' });
  }

  const cleanItems = [];
  for (let i = 0; i < items.length; i++) {
    const m = items[i];
    const ans = String(m.correct_option || '').trim().toUpperCase();
    if (!m.question_text || !m.option_a || !m.option_b || !m.option_c || !m.option_d || !['A', 'B', 'C', 'D'].includes(ans)) {
      return res.status(400).json({
        error: `Item #${i + 1} is incomplete. Every MCQ needs a question, options A–D, and a valid correct answer (A/B/C/D).`,
      });
    }
    cleanItems.push({
      book: String(m.book ?? '').trim(),
      unit: String(m.unit ?? '').trim(),
      chapter: String(m.chapter ?? '').trim(),
      unit_topic: String(m.unit_topic ?? '').trim(),
      question_text: String(m.question_text).trim(),
      option_a: String(m.option_a).trim(),
      option_b: String(m.option_b).trim(),
      option_c: String(m.option_c).trim(),
      option_d: String(m.option_d).trim(),
      correct_option: ans,
      explanation: String(m.explanation || '').trim(),
      tags: normalizeTags(m.tags, ['General']),
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const BATCH_SIZE = 500;
    let insertedCount = 0;

    for (let i = 0; i < cleanItems.length; i += BATCH_SIZE) {
      const batch = cleanItems.slice(i, i + BATCH_SIZE);
      const values = [];
      const placeholders = batch.map((item, idx) => {
        const base = idx * 14;
        values.push(
          item.book,
          item.unit,
          item.chapter,
          item.unit_topic,
          item.question_text,
          item.option_a,
          item.option_b,
          item.option_c,
          item.option_d,
          item.correct_option,
          item.explanation,
          item.tags,
          targetStatus,
          req.admin.id
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14})`;
      });

      await client.query(
        `INSERT INTO mcqs
          (book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, tags, status, uploaded_by)
         VALUES ${placeholders.join(', ')}`,
        values
      );
      insertedCount += batch.length;
    }

    await client.query('COMMIT');
    res.status(201).json({ inserted: insertedCount, status: targetStatus });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/mcqs/publish-drafts — Publish selected draft IDs or all drafts
router.post('/publish-drafts', requireAdmin, requirePermission('can_manage_bank'), async (req, res, next) => {
  try {
    const { ids, all } = req.body || {};
    let result;
    if (all === true) {
      result = await pool.query(
        `UPDATE mcqs SET status = 'published' WHERE status = 'draft' RETURNING id`
      );
    } else if (Array.isArray(ids) && ids.length > 0) {
      const cleanIds = ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
      if (cleanIds.length === 0) {
        return res.status(400).json({ error: 'No valid draft IDs provided.' });
      }
      result = await pool.query(
        `UPDATE mcqs SET status = 'published' WHERE status = 'draft' AND id = ANY($1::int[]) RETURNING id`,
        [cleanIds]
      );
    } else {
      return res.status(400).json({ error: 'Provide draft IDs or set all: true.' });
    }

    res.json({ published: result.rowCount });
  } catch (err) {
    next(err);
  }
});

// GET /api/mcqs/manage — Manage Question Bank ('published') or Drafts ('draft')
router.get('/manage', requireAdmin, requireAnyPermission('can_upload', 'can_manage_bank'), async (req, res, next) => {
  try {
    const {
      search = '',
      book = 'ALL',
      unit = 'ALL',
      chapter = 'ALL',
      unit_topic = 'ALL',
      tag = 'ALL',
      status = 'published',
      page = 1,
      page_size = 25,
    } = req.query;
    const limit = Math.min(Math.max(Number(page_size) || 25, 1), 100);
    const offset = (Math.max(Number(page) || 1, 1) - 1) * limit;

    const conditions = [];
    const params = [];

    if (status && status !== 'ALL') {
      const cleanStatus = status === 'draft' ? 'draft' : 'published';
      params.push(cleanStatus);
      conditions.push(`status = $${params.length}`);
    }

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(`(question_text ILIKE $${params.length} OR book ILIKE $${params.length} OR unit ILIKE $${params.length} OR chapter ILIKE $${params.length} OR unit_topic ILIKE $${params.length})`);
    }
    if (book && book !== 'ALL') {
      params.push(String(book));
      conditions.push(`book = $${params.length}`);
    }
    if (unit && unit !== 'ALL') {
      params.push(String(unit));
      conditions.push(`unit = $${params.length}`);
    }
    if (chapter && chapter !== 'ALL') {
      params.push(String(chapter));
      conditions.push(`chapter = $${params.length}`);
    }
    if (unit_topic && unit_topic !== 'ALL') {
      params.push(String(unit_topic));
      conditions.push(`unit_topic = $${params.length}`);
    }
    if (tag && tag !== 'ALL') {
      params.push(String(tag));
      conditions.push(`$${params.length} = ANY(tags)`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM mcqs ${where}`, params);

    params.push(limit, offset);
    const rowsRes = await pool.query(
      `SELECT id, book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, tags, status, created_at
       FROM mcqs ${where}
       ORDER BY id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      total: countRes.rows[0].total,
      page: Number(page) || 1,
      page_size: limit,
      mcqs: rowsRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/mcqs/:id — Edit an existing MCQ (published or draft)
router.put('/:id', requireAdmin, requireAnyPermission('can_upload', 'can_manage_bank'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const {
      book,
      unit,
      chapter,
      unit_topic,
      question_text,
      option_a,
      option_b,
      option_c,
      option_d,
      correct_option,
      explanation,
      tags,
      status,
    } = req.body || {};

    const existingRes = await pool.query('SELECT id, status FROM mcqs WHERE id = $1', [id]);
    if (existingRes.rows.length === 0) return res.status(404).json({ error: 'MCQ not found.' });
    const currentStatus = existingRes.rows[0].status;
    const nextStatus = status === 'draft' || status === 'published' ? status : currentStatus;

    if ((currentStatus === 'published' || nextStatus === 'published') && !req.admin.is_super_admin && !req.admin.can_manage_bank) {
      return res.status(403).json({
        error: "Access denied: missing 'can_manage_bank' permission to edit or publish bank MCQs.",
      });
    }

    const ans = String(correct_option || '').trim().toUpperCase();
    if (!question_text || !option_a || !option_b || !option_c || !option_d || !['A', 'B', 'C', 'D'].includes(ans)) {
      return res.status(400).json({ error: 'Question, options A–D, and a valid correct option (A–D) are required.' });
    }

    const { rows } = await pool.query(
      `UPDATE mcqs
       SET book = $1, unit = $2, chapter = $3, unit_topic = $4,
           question_text = $5, option_a = $6, option_b = $7, option_c = $8, option_d = $9,
           correct_option = $10, explanation = $11, tags = $12, status = $13
       WHERE id = $14
       RETURNING id, book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, tags, status, created_at`,
      [
        String(book ?? '').trim(),
        String(unit ?? '').trim(),
        String(chapter ?? '').trim(),
        String(unit_topic ?? '').trim(),
        String(question_text).trim(),
        String(option_a).trim(),
        String(option_b).trim(),
        String(option_c).trim(),
        String(option_d).trim(),
        ans,
        String(explanation || '').trim(),
        normalizeTags(tags, ['General']),
        nextStatus,
        id,
      ]
    );

    res.json({ mcq: rows[0] });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/mcqs/:id
router.delete('/:id', requireAdmin, requireAnyPermission('can_upload', 'can_manage_bank'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existingRes = await pool.query('SELECT id, status FROM mcqs WHERE id = $1', [id]);
    if (existingRes.rows.length === 0) return res.status(404).json({ error: 'MCQ not found.' });

    if (existingRes.rows[0].status === 'published' && !req.admin.is_super_admin && !req.admin.can_manage_bank) {
      return res.status(403).json({
        error: "Access denied: missing 'can_manage_bank' permission to delete published MCQs.",
      });
    }

    await pool.query('DELETE FROM mcqs WHERE id = $1', [id]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
