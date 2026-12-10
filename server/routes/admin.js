const express = require('express');
const { pool } = require('../db');
const { requireAdmin, requirePermission } = require('../middleware/auth');

const router = express.Router();

// GET /api/admin/analytics — Overall KPIs + Learner Performance Table (requires can_view_data)
router.get('/analytics', requireAdmin, requirePermission('can_view_data'), async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();

    const kpiRes = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM mcqs WHERE status = 'published') AS total_mcqs,
        (SELECT COUNT(*)::int FROM learners) AS total_learners,
        (SELECT COUNT(*)::int FROM test_sessions WHERE mode = 'test' AND completed_at IS NOT NULL) AS total_tests,
        (SELECT COUNT(*)::int FROM learner_answers) AS total_answers,
        (SELECT COALESCE(SUM(CASE WHEN is_correct THEN 1 ELSE 0 END), 0)::int FROM learner_answers) AS total_right
    `);

    const kpi = kpiRes.rows[0];
    const avgAccuracy = kpi.total_answers > 0 ? Math.round((kpi.total_right / kpi.total_answers) * 100) : 0;

    const params = [];
    let where = '';
    if (search) {
      params.push(`%${search}%`);
      where = `WHERE l.name ILIKE $1 OR l.gender ILIKE $1`;
    }

    const learnersRes = await pool.query(
      `SELECT
         l.id, l.name, l.age, l.gender, l.current_streak, l.best_streak, l.created_at, l.last_active_at,
         COUNT(la.id)::int AS attempted,
         COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count,
         (SELECT COUNT(*)::int FROM test_sessions ts WHERE ts.learner_id = l.id AND ts.mode = 'test' AND ts.completed_at IS NOT NULL) AS tests_taken
       FROM learners l
       LEFT JOIN learner_answers la ON la.learner_id = l.id
       ${where}
       GROUP BY l.id
       ORDER BY l.last_active_at DESC
       LIMIT 200`,
      params
    );

    const learners = learnersRes.rows.map((l) => ({
      ...l,
      accuracy: l.attempted > 0 ? Math.round((l.right_count / l.attempted) * 100) : 0,
    }));

    res.json({
      kpis: {
        total_mcqs: kpi.total_mcqs,
        total_learners: kpi.total_learners,
        total_tests: kpi.total_tests,
        total_answers: kpi.total_answers,
        avg_accuracy: avgAccuracy,
      },
      learners,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/learners/:id — Individual Learner Deep-Dive Progress
router.get('/learners/:id', requireAdmin, requirePermission('can_view_data'), async (req, res, next) => {
  try {
    const learnerId = Number(req.params.id);
    const learnerRes = await pool.query(
      'SELECT id, name, age, gender, current_streak, best_streak, created_at, last_active_at FROM learners WHERE id = $1',
      [learnerId]
    );
    if (learnerRes.rows.length === 0) {
      return res.status(404).json({ error: 'Learner not found.' });
    }

    const chapterRes = await pool.query(
      `SELECT
         m.chapter,
         COUNT(*)::int AS attempted,
         COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count
       FROM learner_answers la
       JOIN mcqs m ON m.id = la.mcq_id
       WHERE la.learner_id = $1
       GROUP BY m.chapter
       ORDER BY attempted DESC`,
      [learnerId]
    );

    const testsRes = await pool.query(
      `SELECT id, chapter_filter, tag_filter, total_questions, correct_count, completed_at
       FROM test_sessions
       WHERE learner_id = $1 AND mode = 'test' AND completed_at IS NOT NULL
       ORDER BY completed_at DESC
       LIMIT 25`,
      [learnerId]
    );

    res.json({
      learner: learnerRes.rows[0],
      chapters: chapterRes.rows.map((c) => ({
        ...c,
        accuracy: c.attempted > 0 ? Math.round((c.right_count / c.attempted) * 100) : 0,
      })),
      tests: testsRes.rows.map((t) => ({
        ...t,
        accuracy: t.total_questions > 0 ? Math.round((t.correct_count / t.total_questions) * 100) : 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/export-learners — Export learner progress CSV
router.get('/export-learners', requireAdmin, requirePermission('can_view_data'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        l.id, l.name, l.age, l.gender, l.best_streak,
        COUNT(la.id)::int AS attempted,
        COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count,
        l.last_active_at
      FROM learners l
      LEFT JOIN learner_answers la ON la.learner_id = l.id
      GROUP BY l.id
      ORDER BY l.last_active_at DESC
    `);

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = ['ID', 'Name', 'Age', 'Gender', 'Attempted', 'Right', 'Accuracy %', 'Best Streak', 'Last Active'];
    const lines = [header.join(',')];

    for (const r of rows) {
      const acc = r.attempted > 0 ? Math.round((r.right_count / r.attempted) * 100) : 0;
      lines.push(
        [r.id, r.name, r.age, r.gender, r.attempted, r.right_count, acc, r.best_streak, r.last_active_at]
          .map(escapeCsv)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="learner-progress.csv"');
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
