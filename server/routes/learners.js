const express = require('express');
const crypto = require('crypto');
const { pool } = require('../db');

const router = express.Router();

// POST /api/learners (Create learner profile with ONLY Name, Age, Gender)
router.post('/', async (req, res, next) => {
  try {
    const { name, age, gender } = req.body || {};
    const trimmedName = String(name || '').trim();
    const numericAge = Number(age);
    const trimmedGender = String(gender || '').trim();

    if (!trimmedName || trimmedName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    }
    if (!Number.isInteger(numericAge) || numericAge < 5 || numericAge > 120) {
      return res.status(400).json({ error: 'Please enter a valid age between 5 and 120.' });
    }
    if (!trimmedGender) {
      return res.status(400).json({ error: 'Please select your gender.' });
    }

    const sessionToken = crypto.randomUUID();
    const { rows } = await pool.query(
      `INSERT INTO learners (name, age, gender, session_token)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, age, gender, session_token, current_streak, best_streak, created_at`,
      [trimmedName, numericAge, trimmedGender, sessionToken]
    );

    res.status(201).json({ learner: rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/learners/me (Resume learner by x-learner-token header)
router.get('/me', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) {
      return res.status(404).json({ error: 'No learner session provided.' });
    }

    const { rows } = await pool.query(
      `SELECT id, name, age, gender, session_token, current_streak, best_streak, created_at
       FROM learners WHERE session_token = $1`,
      [String(token)]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Learner profile not found.' });
    }

    res.json({ learner: rows[0] });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/learners/me (Update current learner's Name, Age, Gender in place)
router.patch('/me', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) {
      return res.status(401).json({ error: 'Learner session required.' });
    }

    const { name, age, gender } = req.body || {};
    const trimmedName = String(name || '').trim();
    const numericAge = Number(age);
    const trimmedGender = String(gender || '').trim();

    if (!trimmedName || trimmedName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    }
    if (!Number.isInteger(numericAge) || numericAge < 5 || numericAge > 120) {
      return res.status(400).json({ error: 'Please enter a valid age between 5 and 120.' });
    }
    if (!trimmedGender) {
      return res.status(400).json({ error: 'Please select your gender.' });
    }

    const { rows } = await pool.query(
      `UPDATE learners
       SET name = $1, age = $2, gender = $3, last_active_at = NOW()
       WHERE session_token = $4
       RETURNING id, name, age, gender, session_token, current_streak, best_streak, created_at`,
      [trimmedName, numericAge, trimmedGender, String(token)]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Learner profile not found.' });
    }

    res.json({ learner: rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/learners/progress (Personal progress dashboard with weak topics & clickable attempt history)
router.get('/progress', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) {
      return res.status(401).json({ error: 'Learner profile required.' });
    }

    const learnerRes = await pool.query(
      `SELECT id, name, age, gender, current_streak, best_streak, created_at
       FROM learners WHERE session_token = $1`,
      [String(token)]
    );
    if (learnerRes.rows.length === 0) {
      return res.status(404).json({ error: 'Learner profile not found.' });
    }
    const learner = learnerRes.rows[0];

    const [summaryRes, chapterRes, topicRes, testsRes, attemptsRes] = await Promise.all([
      pool.query(
        `WITH latest_answers AS (
           SELECT DISTINCT ON (mcq_id) mcq_id, is_correct
           FROM learner_answers
           WHERE learner_id = $1
           ORDER BY mcq_id, answered_at DESC, id DESC
         )
         SELECT
           COUNT(*)::int AS total_attempted,
           COALESCE(SUM(CASE WHEN is_correct THEN 1 ELSE 0 END), 0)::int AS total_right
         FROM latest_answers`,
        [learner.id]
      ),
      pool.query(
        `WITH latest_answers AS (
           SELECT DISTINCT ON (mcq_id) mcq_id, is_correct
           FROM learner_answers
           WHERE learner_id = $1
           ORDER BY mcq_id, answered_at DESC, id DESC
         )
         SELECT
           COALESCE(NULLIF(m.chapter, ''), NULLIF(m.unit, ''), m.book) AS chapter,
           COUNT(*)::int AS attempted,
           COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count
         FROM latest_answers la
         JOIN mcqs m ON m.id = la.mcq_id
         GROUP BY COALESCE(NULLIF(m.chapter, ''), NULLIF(m.unit, ''), m.book)
         ORDER BY attempted DESC, chapter ASC`,
        [learner.id]
      ),
      pool.query(
        `WITH latest_answers AS (
           SELECT DISTINCT ON (mcq_id) mcq_id, is_correct
           FROM learner_answers
           WHERE learner_id = $1
           ORDER BY mcq_id, answered_at DESC, id DESC
         )
         SELECT
           COALESCE(NULLIF(m.chapter, ''), NULLIF(m.unit, ''), m.book) AS chapter,
           COALESCE(NULLIF(m.unit_topic, ''), 'General') AS unit_topic,
           COUNT(*)::int AS attempted,
           COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count
         FROM latest_answers la
         JOIN mcqs m ON m.id = la.mcq_id
         GROUP BY COALESCE(NULLIF(m.chapter, ''), NULLIF(m.unit, ''), m.book), COALESCE(NULLIF(m.unit_topic, ''), 'General')
         ORDER BY (COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::float / COUNT(*)) ASC, COUNT(*) DESC`,
        [learner.id]
      ),
      pool.query(
        `SELECT ts.id, ts.chapter_filter, ts.tag_filter, ts.total_questions, ts.correct_count,
                ts.created_at, ts.completed_at, pt.title AS published_test_title
         FROM test_sessions ts
         LEFT JOIN published_tests pt ON pt.id = ts.published_test_id
         WHERE ts.learner_id = $1 AND ts.mode = 'test' AND ts.completed_at IS NOT NULL
         ORDER BY ts.completed_at DESC
         LIMIT 20`,
        [learner.id]
      ),
      pool.query(
        `SELECT la.id AS attempt_id, la.mcq_id, la.selected_option, la.is_correct, la.answered_at,
                m.book, m.unit, m.chapter, m.unit_topic, m.question_text,
                m.option_a, m.option_b, m.option_c, m.option_d, m.correct_option, m.explanation
         FROM learner_answers la
         JOIN mcqs m ON m.id = la.mcq_id
         WHERE la.learner_id = $1
         ORDER BY la.answered_at DESC
         LIMIT 100`,
        [learner.id]
      ),
    ]);

    const totalAttempted = summaryRes.rows[0].total_attempted;
    const totalRight = summaryRes.rows[0].total_right;
    const accuracy = totalAttempted > 0 ? Math.round((totalRight / totalAttempted) * 100) : 0;

    const topics = topicRes.rows.map((t) => {
      const acc = t.attempted > 0 ? Math.round((t.right_count / t.attempted) * 100) : 0;
      return {
        chapter: t.chapter,
        unit_topic: t.unit_topic,
        attempted: t.attempted,
        right_count: t.right_count,
        wrong_count: t.attempted - t.right_count,
        accuracy: acc,
      };
    });

    const needsImprovement = topics.filter((t) => t.wrong_count > 0 && t.accuracy < 75).slice(0, 6);

    res.json({
      learner,
      summary: {
        total_attempted: totalAttempted,
        total_right: totalRight,
        total_wrong: totalAttempted - totalRight,
        accuracy,
        current_streak: learner.current_streak,
        best_streak: learner.best_streak,
        tests_completed: testsRes.rows.length,
      },
      chapters: chapterRes.rows.map((c) => ({
        chapter: c.chapter,
        attempted: c.attempted,
        right_count: c.right_count,
        accuracy: c.attempted > 0 ? Math.round((c.right_count / c.attempted) * 100) : 0,
      })),
      topics,
      needs_improvement: needsImprovement,
      recent_tests: testsRes.rows.map((t) => ({
        ...t,
        accuracy: t.total_questions > 0 ? Math.round((t.correct_count / t.total_questions) * 100) : 0,
      })),
      attempts: attemptsRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
