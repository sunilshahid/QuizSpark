const express = require('express');
const { pool } = require('../db');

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

    const idRes = await pool.query(`SELECT id FROM mcqs WHERE ${conditions.join(' AND ')}`, params);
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

      if (!chapterStats[mcq.chapter]) {
        chapterStats[mcq.chapter] = { chapter: mcq.chapter, total: 0, right: 0 };
      }
      chapterStats[mcq.chapter].total++;
      if (isCorrect) chapterStats[mcq.chapter].right++;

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
