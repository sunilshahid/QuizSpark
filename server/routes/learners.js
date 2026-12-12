const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { notifyLoggedInAdmins } = require('../utils/firebaseNotifier');

const router = express.Router();

function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

function validateUsername(u) {
  return /^[a-z0-9_.]{3,40}$/.test(u);
}

// POST /api/learners (Create learner profile with unique username + 4+ char password/PIN)
router.post('/', async (req, res, next) => {
  try {
    const { name, username, password, age, gender } = req.body || {};
    const trimmedName = String(name || '').trim();
    const cleanUsername = normalizeUsername(username);
    const rawPassword = String(password || '');
    const numericAge = Number(age);
    const trimmedGender = String(gender || '').trim();

    if (!trimmedName || trimmedName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    }
    if (!validateUsername(cleanUsername)) {
      return res.status(400).json({
        error: 'Username must be 3–40 characters using only letters, numbers, underscores, or dots.',
      });
    }
    if (rawPassword.length < 4) {
      return res.status(400).json({ error: 'Password / PIN must be at least 4 characters.' });
    }
    if (!Number.isInteger(numericAge) || numericAge < 5 || numericAge > 120) {
      return res.status(400).json({ error: 'Please enter a valid age between 5 and 120.' });
    }
    if (!trimmedGender) {
      return res.status(400).json({ error: 'Please select your gender.' });
    }

    const existing = await pool.query(
      'SELECT id FROM learners WHERE LOWER(username) = $1 LIMIT 1',
      [cleanUsername]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'That username is already taken. Please choose another one.' });
    }

    const pinHash = await bcrypt.hash(rawPassword, 10);
    const sessionToken = crypto.randomUUID();
    const { rows } = await pool.query(
      `INSERT INTO learners (name, username, pin_hash, age, gender, session_token)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, username, age, gender, session_token, current_streak, best_streak, created_at,
                 (pin_hash IS NOT NULL) AS has_password`,
      [trimmedName, cleanUsername, pinHash, numericAge, trimmedGender, sessionToken]
    );

    res.status(201).json({ learner: rows[0] });
  } catch (err) {
    next(err);
  }
});

// POST /api/learners/login — Sign back in with username + password/PIN (recovers after clearing browser history)
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    const cleanUsername = normalizeUsername(username);
    const rawPassword = String(password || '');

    if (!cleanUsername || !rawPassword) {
      return res.status(400).json({ error: 'Username and password / PIN are required.' });
    }

    const { rows } = await pool.query(
      `SELECT id, name, username, pin_hash, age, gender, session_token, current_streak, best_streak, created_at
       FROM learners WHERE LOWER(username) = $1 LIMIT 1`,
      [cleanUsername]
    );

    if (rows.length === 0 || !rows[0].pin_hash) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const valid = await bcrypt.compare(rawPassword, rows[0].pin_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    await pool.query('UPDATE learners SET last_active_at = NOW() WHERE id = $1', [rows[0].id]);

    const { pin_hash: _removed, ...safeLearner } = rows[0];
    res.json({ learner: { ...safeLearner, has_password: true } });
  } catch (err) {
    next(err);
  }
});

// POST /api/learners/requests — Submit a password reset or general help request to Admin
router.post('/requests', async (req, res, next) => {
  try {
    const { username = '', request_type = 'password_reset', message = '' } = req.body || {};
    const cleanType = request_type === 'other' ? 'other' : 'password_reset';
    const cleanUsername = normalizeUsername(username);
    const cleanMsg = String(message || '').trim();

    let learnerId = null;
    if (cleanUsername) {
      const lRes = await pool.query(
        'SELECT id FROM learners WHERE LOWER(username) = $1 LIMIT 1',
        [cleanUsername]
      );
      if (lRes.rows.length > 0) learnerId = lRes.rows[0].id;
    }

    if (cleanType === 'password_reset') {
      if (!cleanUsername) {
        return res.status(400).json({ error: 'Please enter your username to request a password reset.' });
      }
      if (!learnerId) {
        return res.status(404).json({ error: 'No account found with that username.' });
      }
    } else if (!cleanMsg) {
      return res.status(400).json({ error: 'Please write a short message describing your request.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO support_requests (learner_id, username, request_type, message)
       VALUES ($1, $2, $3, $4)
       RETURNING id, request_type, status, created_at`,
      [learnerId, cleanUsername, cleanType, cleanMsg]
    );

    // Notify only currently logged-in admins
    notifyLoggedInAdmins({
      title: cleanType === 'password_reset' ? 'Password Reset Request' : 'Student Help Request',
      body: cleanUsername
        ? `@${cleanUsername}: ${cleanMsg || 'Requested a password reset'}`
        : cleanMsg || 'New student request received',
      data: { type: 'admin_request', request_id: rows[0].id },
    }).catch(() => {});

    res.status(201).json({
      request: rows[0],
      info:
        cleanType === 'password_reset'
          ? 'Password reset request sent to Admin! Once reset, sign in with your new password.'
          : 'Your request has been sent to the Admin.',
    });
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
      `SELECT id, name, username, age, gender, session_token, current_streak, best_streak, created_at,
              (pin_hash IS NOT NULL) AS has_password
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

// PATCH /api/learners/me (Update current learner's Name, Username, Password/PIN, Age, Gender)
router.patch('/me', async (req, res, next) => {
  try {
    const token = req.headers['x-learner-token'];
    if (!token) {
      return res.status(401).json({ error: 'Learner session required.' });
    }

    const currentRes = await pool.query(
      'SELECT id, username, pin_hash FROM learners WHERE session_token = $1',
      [String(token)]
    );
    if (currentRes.rows.length === 0) {
      return res.status(404).json({ error: 'Learner profile not found.' });
    }
    const current = currentRes.rows[0];

    const { name, username, password, age, gender } = req.body || {};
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

    let nextUsername = current.username;
    if (username !== undefined && String(username).trim() !== '') {
      const cleanU = normalizeUsername(username);
      if (!validateUsername(cleanU)) {
        return res.status(400).json({
          error: 'Username must be 3–40 characters using only letters, numbers, underscores, or dots.',
        });
      }
      const dup = await pool.query(
        'SELECT id FROM learners WHERE LOWER(username) = $1 AND id <> $2 LIMIT 1',
        [cleanU, current.id]
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({ error: 'That username is already taken.' });
      }
      nextUsername = cleanU;
    }

    let nextPinHash = current.pin_hash;
    if (password !== undefined && String(password) !== '') {
      if (String(password).length < 4) {
        return res.status(400).json({ error: 'Password / PIN must be at least 4 characters.' });
      }
      nextPinHash = await bcrypt.hash(String(password), 10);
    }

    const { rows } = await pool.query(
      `UPDATE learners
       SET name = $1, username = $2, pin_hash = $3, age = $4, gender = $5, last_active_at = NOW()
       WHERE id = $6
       RETURNING id, name, username, age, gender, session_token, current_streak, best_streak, created_at,
                 (pin_hash IS NOT NULL) AS has_password`,
      [trimmedName, nextUsername, nextPinHash, numericAge, trimmedGender, current.id]
    );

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
      `SELECT id, name, username, age, gender, current_streak, best_streak, created_at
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
           COALESCE(NULLIF(TRIM(m.chapter), ''), NULLIF(TRIM(m.unit), ''), NULLIF(TRIM(m.book), ''), 'General') AS chapter,
           COUNT(*)::int AS attempted,
           COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count
         FROM latest_answers la
         JOIN mcqs m ON m.id = la.mcq_id
         GROUP BY COALESCE(NULLIF(TRIM(m.chapter), ''), NULLIF(TRIM(m.unit), ''), NULLIF(TRIM(m.book), ''), 'General')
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
           COALESCE(NULLIF(TRIM(m.chapter), ''), NULLIF(TRIM(m.unit), ''), NULLIF(TRIM(m.book), ''), 'General') AS chapter,
           COALESCE(NULLIF(m.unit_topic, ''), 'General') AS unit_topic,
           COUNT(*)::int AS attempted,
           COALESCE(SUM(CASE WHEN la.is_correct THEN 1 ELSE 0 END), 0)::int AS right_count
         FROM latest_answers la
         JOIN mcqs m ON m.id = la.mcq_id
         GROUP BY COALESCE(NULLIF(TRIM(m.chapter), ''), NULLIF(TRIM(m.unit), ''), NULLIF(TRIM(m.book), ''), 'General'), COALESCE(NULLIF(m.unit_topic, ''), 'General')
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

// POST /api/learners/fcm-token — Register device push token for logged-in learner
router.post('/fcm-token', async (req, res, next) => {
  try {
    const sessionToken = req.headers['x-learner-token'];
    const fcmToken = String(req.body?.token || '').trim();
    if (!sessionToken) return res.status(401).json({ error: 'Learner session required.' });
    if (!fcmToken) return res.status(400).json({ error: 'FCM token is required.' });

    const lRes = await pool.query('SELECT id FROM learners WHERE session_token = $1 LIMIT 1', [sessionToken]);
    if (lRes.rows.length === 0) return res.status(404).json({ error: 'Learner not found.' });

    await pool.query(
      `INSERT INTO fcm_tokens (token, role, learner_id, admin_id, updated_at)
       VALUES ($1, 'learner', $2, NULL, NOW())
       ON CONFLICT (token) DO UPDATE
       SET role = 'learner', learner_id = $2, admin_id = NULL, updated_at = NOW()`,
      [fcmToken, lRes.rows[0].id]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/learners/fcm-token — Unregister learner token on sign-out/switch
router.delete('/fcm-token', async (req, res, next) => {
  try {
    const fcmToken = String(req.body?.token || '').trim();
    if (fcmToken) {
      await pool.query("DELETE FROM fcm_tokens WHERE token = $1 AND role = 'learner'", [fcmToken]);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

