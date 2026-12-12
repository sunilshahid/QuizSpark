const express = require('express');
const { pool } = require('../db');
const { notifyStudents } = require('../utils/firebaseNotifier');
const { requireAdmin, requirePermission, requireAnyPermission } = require('../middleware/auth');

const router = express.Router();

function sampleIds(ids, count) {
  const arr = [...ids];
  const target = Math.min(count, arr.length);
  for (let i = 0; i < target; i++) {
    const j = i + Math.floor(Math.random() * (arr.length - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, target);
}

function buildFilterWhere({ book = 'ALL', unit = 'ALL', chapter = 'ALL', unit_topic = 'ALL', tags = [], tag = 'ALL' }) {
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

  const tagList = Array.isArray(tags)
    ? tags.map((t) => String(t).trim()).filter((t) => t && t !== 'ALL')
    : tag && tag !== 'ALL'
    ? [String(tag).trim()]
    : [];

  if (tagList.length > 0) {
    params.push(tagList);
    conditions.push(`tags && $${params.length}::text[]`);
  }

  return { whereClause: conditions.join(' AND '), params, tagList };
}

// ============================================================================
// STUDENT PUBLISHED / ASSIGNED TESTS
// ============================================================================

// GET /api/tests/published — Active published tests + learner completion status
router.get('/published', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    let learnerId = null;
    if (token) {
      const lRes = await pool.query('SELECT id FROM learners WHERE session_token = $1', [String(token)]);
      if (lRes.rows.length > 0) learnerId = lRes.rows[0].id;
    }

    const testsRes = await pool.query(
      `SELECT id, title, description, book, unit, chapter, unit_topic, tags,
              COALESCE(array_length(mcq_ids, 1), 0)::int AS question_count,
              time_limit_min, created_at
       FROM published_tests
       WHERE is_active = TRUE
       ORDER BY created_at DESC`
    );

    let attemptsByTest = new Map();
    if (learnerId && testsRes.rows.length > 0) {
      const testIds = testsRes.rows.map((t) => t.id);
      const attRes = await pool.query(
        `SELECT DISTINCT ON (published_test_id)
                published_test_id, id AS session_id, total_questions, correct_count, completed_at
         FROM test_sessions
         WHERE learner_id = $1 AND published_test_id = ANY($2::int[]) AND completed_at IS NOT NULL
         ORDER BY published_test_id, completed_at DESC`,
        [learnerId, testIds]
      );
      attRes.rows.forEach((a) => {
        attemptsByTest.set(a.published_test_id, {
          session_id: a.session_id,
          total_questions: a.total_questions,
          correct_count: a.correct_count,
          accuracy: a.total_questions > 0 ? Math.round((a.correct_count / a.total_questions) * 100) : 0,
          completed_at: a.completed_at,
        });
      });
    }

    const tests = testsRes.rows.map((t) => ({
      ...t,
      my_attempt: attemptsByTest.get(t.id) || null,
    }));

    res.json({
      tests,
      pending_count: tests.filter((t) => !t.my_attempt).length,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/tests/published/:id/start — Start an Admin-published test with its exact MCQs & timer
router.post('/published/:id/start', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) return res.status(401).json({ error: 'Learner profile required.' });

    const learnerRes = await pool.query('SELECT id FROM learners WHERE session_token = $1', [String(token)]);
    if (learnerRes.rows.length === 0) {
      return res.status(404).json({ error: 'Learner profile not found.' });
    }
    const learnerId = learnerRes.rows[0].id;

    const testId = Number(req.params.id);
    const ptRes = await pool.query(
      `SELECT id, title, description, book, chapter, unit_topic, tags, mcq_ids, time_limit_min, is_active
       FROM published_tests WHERE id = $1`,
      [testId]
    );
    if (ptRes.rows.length === 0 || !ptRes.rows[0].is_active) {
      return res.status(404).json({ error: 'This test is not available.' });
    }
    const pt = ptRes.rows[0];

    const existingAttempt = await pool.query(
      `SELECT id FROM test_sessions
       WHERE learner_id = $1 AND published_test_id = $2 AND completed_at IS NOT NULL
       LIMIT 1`,
      [learnerId, testId]
    );
    if (existingAttempt.rows.length > 0) {
      return res.status(409).json({
        error: 'You have already submitted this assigned test. Use Practice Mode to review these topics.',
      });
    }

    const mcqRes = await pool.query(
      `SELECT id, book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, tags
       FROM mcqs WHERE id = ANY($1::int[])`,
      [pt.mcq_ids]
    );
    const byId = new Map(mcqRes.rows.map((m) => [m.id, m]));
    const questions = pt.mcq_ids.map((id) => byId.get(id)).filter(Boolean);

    if (questions.length === 0) {
      return res.status(404).json({ error: 'No questions remain in this published test.' });
    }

    const sessionRes = await pool.query(
      `INSERT INTO test_sessions (learner_id, mode, chapter_filter, unit_filter, tag_filter, total_questions, published_test_id)
       VALUES ($1, 'test', $2, $3, $4, $5, $6)
       RETURNING id, total_questions, chapter_filter, tag_filter, published_test_id, created_at`,
      [
        learnerId,
        pt.title,
        pt.unit_topic !== 'ALL' ? pt.unit_topic : null,
        pt.tags?.length > 0 ? pt.tags.join(', ') : null,
        questions.length,
        pt.id,
      ]
    );

    res.status(201).json({
      session: sessionRes.rows[0],
      published_test: {
        id: pt.id,
        title: pt.title,
        description: pt.description,
        time_limit_min: pt.time_limit_min,
      },
      questions,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// ADMIN PUBLISHED TESTS & PER-STUDENT QUESTION RESULTS
// ============================================================================

// GET /api/tests/admin/published — List all published tests with attempt stats
router.get('/admin/published', requireAdmin, requireAnyPermission('can_create_tests', 'can_view_test_results'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT pt.id, pt.title, pt.description, pt.book, pt.unit, pt.chapter, pt.unit_topic, pt.tags,
              COALESCE(array_length(pt.mcq_ids, 1), 0)::int AS question_count,
              pt.time_limit_min, pt.is_active, pt.created_at,
              COUNT(ts.id) FILTER (WHERE ts.completed_at IS NOT NULL)::int AS attempts_count,
              COALESCE(ROUND(AVG(
                CASE WHEN ts.completed_at IS NOT NULL AND ts.total_questions > 0
                THEN (ts.correct_count::numeric / ts.total_questions) * 100
                END
              )), 0)::int AS avg_accuracy
       FROM published_tests pt
       LEFT JOIN test_sessions ts ON ts.published_test_id = pt.id
       GROUP BY pt.id
       ORDER BY pt.created_at DESC`
    );
    res.json({ tests: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/tests/admin/published — Create a published test (filter-random OR picked/created MCQs)
router.post('/admin/published', requireAdmin, requirePermission('can_create_tests'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const {
      title,
      description = '',
      count = 20,
      time_limit_min = 0,
      book = 'ALL',
      unit = 'ALL',
      chapter = 'ALL',
      unit_topic = 'ALL',
      tags = [],
      selected_mcq_ids = [],
      new_mcqs = [],
    } = req.body || {};

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      return res.status(400).json({ error: 'Please enter a title for this test.' });
    }

    const explicitIds = Array.isArray(selected_mcq_ids)
      ? selected_mcq_ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    const customMcqs = Array.isArray(new_mcqs) ? new_mcqs : [];

    await client.query('BEGIN');

    const createdIds = [];
    for (let i = 0; i < customMcqs.length; i++) {
      const m = customMcqs[i];
      const ans = String(m.correct_option || '').trim().toUpperCase();
      if (!m.question_text || !m.option_a || !m.option_b || !m.option_c || !m.option_d || !['A', 'B', 'C', 'D'].includes(ans)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Custom MCQ #${i + 1} is incomplete. Every MCQ needs a question, options A–D, and a correct answer.`,
        });
      }
      const mBook = String(m.book || (book !== 'ALL' ? book : 'General Book')).trim() || 'General Book';
      const mUnit = String(m.unit ?? (unit !== 'ALL' ? unit : '')).trim();
      const mChap = String(m.chapter ?? (chapter !== 'ALL' ? chapter : '')).trim();
      const mTopic = String(m.unit_topic ?? (unit_topic !== 'ALL' ? unit_topic : '')).trim();
      const mTags = Array.isArray(m.tags) && m.tags.length > 0 ? m.tags : (Array.isArray(tags) && tags.length > 0 ? tags : ['General']);

      const ins = await client.query(
        `INSERT INTO mcqs
          (book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, tags, status, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'published', $13)
         RETURNING id`,
        [
          mBook,
          mUnit,
          mChap,
          mTopic,
          String(m.question_text).trim(),
          String(m.option_a).trim(),
          String(m.option_b).trim(),
          String(m.option_c).trim(),
          String(m.option_d).trim(),
          ans,
          String(m.explanation || '').trim(),
          mTags,
          req.admin.id,
        ]
      );
      createdIds.push(ins.rows[0].id);
    }

    let pickedIds = [...new Set([...explicitIds, ...createdIds])];
    const tagList = Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter((t) => t && t !== 'ALL') : [];

    if (pickedIds.length === 0) {
      const { whereClause, params } = buildFilterWhere({ book, unit, chapter, unit_topic, tags });
      const idRes = await client.query(`SELECT id FROM mcqs WHERE ${whereClause}`, params);
      const allIds = idRes.rows.map((r) => r.id);
      if (allIds.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'No MCQs match those filters. Select or create MCQs instead.' });
      }
      const requestedCount =
        String(count).toUpperCase() === 'ALL'
          ? Math.min(allIds.length, 500)
          : Math.min(Math.max(Number(count) || 20, 1), 500);
      pickedIds = sampleIds(allIds, requestedCount);
    }

    const cleanTimeLimit = Math.max(0, Math.min(Number(time_limit_min) || 0, 300));

    const { rows } = await client.query(
      `INSERT INTO published_tests
        (title, description, book, unit, chapter, unit_topic, tags, mcq_ids, time_limit_min, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, title, description, book, unit, chapter, unit_topic, tags,
                 COALESCE(array_length(mcq_ids, 1), 0)::int AS question_count,
                 time_limit_min, is_active, created_at`,
      [
        cleanTitle,
        String(description || '').trim(),
        String(book || 'ALL'),
        String(unit || 'ALL'),
        String(chapter || 'ALL'),
        String(unit_topic || 'ALL'),
        tagList,
        pickedIds,
        cleanTimeLimit,
        req.admin.id,
      ]
    );

    await client.query('COMMIT');

    if (rows[0]?.is_active) {
      notifyStudents({
        title: 'New Assigned Test Published',
        body: `${rows[0].title} (${rows[0].question_count} MCQs) is now available.`,
        data: { type: 'published_test', test_id: rows[0].id },
      }).catch(() => {});
    }

    res.status(201).json({ test: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// PATCH /api/tests/admin/published/:id — Toggle active status
router.patch('/admin/published/:id', requireAdmin, requirePermission('can_create_tests'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { is_active } = req.body || {};
    const { rows } = await pool.query(
      `UPDATE published_tests SET is_active = $1 WHERE id = $2
       RETURNING id, is_active`,
      [Boolean(is_active), id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Published test not found.' });
    res.json({ test: rows[0] });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/tests/admin/published/:id
router.delete('/admin/published/:id', requireAdmin, requirePermission('can_create_tests'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await pool.query('DELETE FROM published_tests WHERE id = $1', [id]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/tests/admin/published/:id/results — Every learner's result for a published test
router.get('/admin/published/:id/results', requireAdmin, requirePermission('can_view_test_results'), async (req, res, next) => {
  try {
    const testId = Number(req.params.id);
    const ptRes = await pool.query(
      `SELECT id, title, description, COALESCE(array_length(mcq_ids, 1), 0)::int AS question_count, time_limit_min, created_at
       FROM published_tests WHERE id = $1`,
      [testId]
    );
    if (ptRes.rows.length === 0) return res.status(404).json({ error: 'Published test not found.' });

    const attemptsRes = await pool.query(
      `SELECT ts.id AS session_id, ts.learner_id, l.name AS learner_name, l.age, l.gender,
              ts.total_questions, ts.correct_count, ts.created_at, ts.completed_at
       FROM test_sessions ts
       JOIN learners l ON l.id = ts.learner_id
       WHERE ts.published_test_id = $1 AND ts.completed_at IS NOT NULL
       ORDER BY ts.completed_at DESC`,
      [testId]
    );

    const results = attemptsRes.rows.map((r) => ({
      ...r,
      wrong_count: r.total_questions - r.correct_count,
      accuracy: r.total_questions > 0 ? Math.round((r.correct_count / r.total_questions) * 100) : 0,
    }));

    res.json({ test: ptRes.rows[0], results });
  } catch (err) {
    next(err);
  }
});

// GET /api/tests/admin/sessions/:sessionId/answers — Question-by-question answers for any learner attempt
router.get('/admin/sessions/:sessionId/answers', requireAdmin, requirePermission('can_view_test_results'), async (req, res, next) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const { rows } = await pool.query(
      `SELECT la.id, la.mcq_id, la.selected_option, la.is_correct, la.answered_at,
              m.question_text, m.option_a, m.option_b, m.option_c, m.option_d, m.correct_option, m.chapter, m.unit_topic
       FROM learner_answers la
       JOIN mcqs m ON m.id = la.mcq_id
       WHERE la.session_id = $1
       ORDER BY la.id ASC`,
      [sessionId]
    );
    res.json({ answers: rows });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// CUSTOM SELF-TEST START & SUBMIT
// ============================================================================

// POST /api/tests/start — Custom test supporting Book/Unit/Chapter/Topic, multi-tags, and count = 'ALL'
router.post('/start', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) return res.status(401).json({ error: 'Learner profile required.' });

    const learnerRes = await pool.query('SELECT id FROM learners WHERE session_token = $1', [String(token)]);
    if (learnerRes.rows.length === 0) {
      return res.status(404).json({ error: 'Learner profile not found.' });
    }
    const learnerId = learnerRes.rows[0].id;

    const { count = 20, book = 'ALL', unit = 'ALL', chapter = 'ALL', unit_topic = 'ALL', tags = [], tag = 'ALL' } = req.body || {};
    const { whereClause, params, tagList } = buildFilterWhere({ book, unit, chapter, unit_topic, tags, tag });

    const idRes = await pool.query(`SELECT id FROM mcqs WHERE ${whereClause}`, params);
    const allIds = idRes.rows.map((r) => r.id);

    if (allIds.length === 0) {
      return res.status(404).json({ error: 'No MCQs match those filters yet. Try broadening your selection.' });
    }

    const requestedCount =
      String(count).toUpperCase() === 'ALL'
        ? Math.min(allIds.length, 500)
        : Math.min(Math.max(Number(count) || 20, 1), 500);

    const pickedIds = sampleIds(allIds, requestedCount);
    const mcqRes = await pool.query(
      `SELECT id, book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, tags
       FROM mcqs WHERE id = ANY($1::int[])`,
      [pickedIds]
    );

    const byId = new Map(mcqRes.rows.map((m) => [m.id, m]));
    const questions = pickedIds.map((id) => byId.get(id)).filter(Boolean);

    const filterLabel =
      chapter && chapter !== 'ALL'
        ? String(chapter)
        : unit && unit !== 'ALL'
        ? String(unit)
        : book && book !== 'ALL'
        ? String(book)
        : null;

    const sessionRes = await pool.query(
      `INSERT INTO test_sessions (learner_id, mode, chapter_filter, unit_filter, tag_filter, total_questions)
       VALUES ($1, 'test', $2, $3, $4, $5)
       RETURNING id, total_questions, chapter_filter, tag_filter, created_at`,
      [
        learnerId,
        filterLabel,
        unit_topic && unit_topic !== 'ALL' ? String(unit_topic) : null,
        tagList.length > 0 ? tagList.join(', ') : null,
        questions.length,
      ]
    );

    res.status(201).json({
      session: sessionRes.rows[0],
      available_matching: allIds.length,
      questions,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/tests/:id/submit — Grade test, save answers, update streaks, return full review
router.post('/:id/submit', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const token = req.headers['x-learner-token'];
    if (!token) return res.status(401).json({ error: 'Learner profile required.' });

    const sessionId = Number(req.params.id);
    const { answers } = req.body || {};
    if (!Array.isArray(answers) || answers.length === 0) {
      return res.status(400).json({ error: 'Please answer at least one question before submitting.' });
    }

    await client.query('BEGIN');

    const learnerRes = await client.query(
      'SELECT id, current_streak, best_streak FROM learners WHERE session_token = $1 FOR UPDATE',
      [String(token)]
    );
    if (learnerRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Learner not found.' });
    }
    const learner = learnerRes.rows[0];

    const sessionRes = await client.query(
      'SELECT id, learner_id, total_questions, completed_at FROM test_sessions WHERE id = $1 FOR UPDATE',
      [sessionId]
    );
    if (sessionRes.rows.length === 0 || sessionRes.rows[0].learner_id !== learner.id) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Test session not found.' });
    }

    const mcqIds = [...new Set(answers.map((a) => Number(a.mcq_id)).filter(Boolean))];
    const mcqRes = await client.query(
      `SELECT id, book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, tags
       FROM mcqs WHERE id = ANY($1::int[])`,
      [mcqIds]
    );
    const mcqMap = new Map(mcqRes.rows.map((m) => [m.id, m]));

    let correctCount = 0;
    let streak = learner.current_streak;
    let bestStreak = learner.best_streak;
    let maxRunInTest = 0;
    let currentTestRun = 0;
    const chapterStats = {};
    const review = [];

    for (const entry of answers) {
      const mcq = mcqMap.get(Number(entry.mcq_id));
      const selected = String(entry.selected_option || '').toUpperCase();
      if (!mcq || !['A', 'B', 'C', 'D'].includes(selected)) continue;

      const isCorrect = mcq.correct_option === selected;
      if (isCorrect) {
        correctCount++;
        streak++;
        currentTestRun++;
        bestStreak = Math.max(bestStreak, streak);
        maxRunInTest = Math.max(maxRunInTest, currentTestRun);
      } else {
        streak = 0;
        currentTestRun = 0;
      }

      await client.query(
        `INSERT INTO learner_answers (session_id, learner_id, mcq_id, selected_option, is_correct)
         VALUES ($1, $2, $3, $4, $5)`,
        [sessionId, learner.id, mcq.id, selected, isCorrect]
      );

      const groupLabel = (mcq.chapter || '').trim() || (mcq.unit || '').trim() || (mcq.book || '').trim() || 'General';
      if (!chapterStats[groupLabel]) {
        chapterStats[groupLabel] = { chapter: groupLabel, total: 0, right: 0 };
      }
      chapterStats[groupLabel].total++;
      if (isCorrect) chapterStats[groupLabel].right++;

      review.push({
        ...mcq,
        selected_option: selected,
        is_correct: isCorrect,
      });
    }

    const totalGraded = review.length;
    await client.query(
      `UPDATE test_sessions
       SET total_questions = $1, correct_count = $2, completed_at = NOW()
       WHERE id = $3`,
      [totalGraded, correctCount, sessionId]
    );

    await client.query(
      `UPDATE learners
       SET current_streak = $1, best_streak = $2, last_active_at = NOW()
       WHERE id = $3`,
      [streak, bestStreak, learner.id]
    );

    await client.query('COMMIT');

    const accuracy = totalGraded > 0 ? Math.round((correctCount / totalGraded) * 100) : 0;

    res.json({
      session_id: sessionId,
      total_questions: totalGraded,
      correct_count: correctCount,
      wrong_count: totalGraded - correctCount,
      accuracy,
      max_streak_in_test: maxRunInTest,
      best_streak: bestStreak,
      chapter_breakdown: Object.values(chapterStats).map((c) => ({
        ...c,
        accuracy: Math.round((c.right / c.total) * 100),
      })),
      review,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;
