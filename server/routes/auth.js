const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { signAdminToken, requireAdmin, requirePermission } = require('../middleware/auth');

const router = express.Router();

const ADMIN_SELECT_COLS = `id, name, email, can_upload, can_manage_bank, can_create_tests,
  can_view_test_results, can_view_data, can_create_admin, can_use_ai, can_use_bookly_lm, ai_about_me, ai_memory_enabled, is_super_admin, created_at`;

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const { rows } = await pool.query(
      `SELECT ${ADMIN_SELECT_COLS}, password_hash
       FROM admins WHERE LOWER(email) = LOWER($1)`,
      [String(email).trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const admin = rows[0];
    const valid = await bcrypt.compare(String(password), admin.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signAdminToken(admin);
    const { password_hash, ...safeAdmin } = admin;
    res.json({ token, admin: safeAdmin });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireAdmin, (req, res) => {
  res.json({ admin: req.admin });
});

// GET /api/auth/admins (requires can_create_admin)
router.get('/admins', requireAdmin, requirePermission('can_create_admin'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${ADMIN_SELECT_COLS}
       FROM admins ORDER BY is_super_admin DESC, created_at DESC`
    );
    res.json({ admins: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/admins (requires can_create_admin)
router.post('/admins', requireAdmin, requirePermission('can_create_admin'), async (req, res, next) => {
  try {
    const {
      name,
      email,
      password,
      can_upload,
      can_manage_bank,
      can_create_tests,
      can_view_test_results,
      can_view_data,
      can_create_admin,
      can_use_ai,
      can_use_bookly_lm,
    } = req.body || {};
    if (!name || !email || !password || String(password).length < 6) {
      return res.status(400).json({ error: 'Name, email, and a password of at least 6 characters are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await pool.query('SELECT id FROM admins WHERE LOWER(email) = $1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'An admin with that email already exists.' });
    }

    const hash = await bcrypt.hash(String(password), 10);
    const { rows } = await pool.query(
      `INSERT INTO admins
        (name, email, password_hash, can_upload, can_manage_bank, can_create_tests, can_view_test_results, can_view_data, can_create_admin, can_use_ai, can_use_bookly_lm, is_super_admin, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE, $12)
       RETURNING ${ADMIN_SELECT_COLS}`,
      [
        String(name).trim(),
        normalizedEmail,
        hash,
        Boolean(can_upload),
        Boolean(can_manage_bank),
        Boolean(can_create_tests),
        Boolean(can_view_test_results),
        Boolean(can_view_data),
        req.admin.is_super_admin ? Boolean(can_create_admin) : false,
        Boolean(can_use_ai),
        Boolean(can_use_bookly_lm),
        req.admin.id,
      ]
    );

    res.status(201).json({ admin: rows[0] });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/admins/:id (requires can_create_admin)
router.patch('/admins/:id', requireAdmin, requirePermission('can_create_admin'), async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const {
      can_upload,
      can_manage_bank,
      can_create_tests,
      can_view_test_results,
      can_view_data,
      can_create_admin,
      can_use_ai,
      can_use_bookly_lm,
    } = req.body || {};

    const target = await pool.query('SELECT id, is_super_admin, can_create_admin FROM admins WHERE id = $1', [targetId]);
    if (target.rows.length === 0) {
      return res.status(404).json({ error: 'Admin not found.' });
    }
    if (target.rows[0].is_super_admin) {
      return res.status(400).json({ error: 'Cannot modify permissions of the primary Super Admin.' });
    }

    const { rows } = await pool.query(
      `UPDATE admins
       SET can_upload = $1, can_manage_bank = $2, can_create_tests = $3,
           can_view_test_results = $4, can_view_data = $5, can_create_admin = $6,
           can_use_ai = $7, can_use_bookly_lm = $8
       WHERE id = $9
       RETURNING ${ADMIN_SELECT_COLS}`,
      [
        Boolean(can_upload),
        Boolean(can_manage_bank),
        Boolean(can_create_tests),
        Boolean(can_view_test_results),
        Boolean(can_view_data),
        req.admin.is_super_admin ? Boolean(can_create_admin) : Boolean(target.rows[0].can_create_admin),
        Boolean(can_use_ai),
        Boolean(can_use_bookly_lm),
        targetId,
      ]
    );
    res.json({ admin: rows[0] });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/auth/admins/:id (requires can_create_admin)
router.delete('/admins/:id', requireAdmin, requirePermission('can_create_admin'), async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.admin.id) {
      return res.status(400).json({ error: 'You cannot delete your own admin account.' });
    }
    const target = await pool.query('SELECT id, is_super_admin FROM admins WHERE id = $1', [targetId]);
    if (target.rows.length === 0) {
      return res.status(404).json({ error: 'Admin not found.' });
    }
    if (target.rows[0].is_super_admin) {
      return res.status(400).json({ error: 'Cannot delete the primary Super Admin.' });
    }

    await pool.query('DELETE FROM admins WHERE id = $1', [targetId]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/fcm-token — Register device push token for currently logged-in admin
router.post('/fcm-token', requireAdmin, async (req, res, next) => {
  try {
    const fcmToken = String(req.body?.token || '').trim();
    if (!fcmToken) return res.status(400).json({ error: 'FCM token is required.' });

    await pool.query(
      `INSERT INTO fcm_tokens (token, role, learner_id, admin_id, updated_at)
       VALUES ($1, 'admin', NULL, $2, NOW())
       ON CONFLICT (token) DO UPDATE
       SET role = 'admin', learner_id = NULL, admin_id = $2, updated_at = NOW()`,
      [fcmToken, req.admin.id]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/auth/fcm-token — Remove admin push token on logout so logged-out admins are not notified
router.delete('/fcm-token', requireAdmin, async (req, res, next) => {
  try {
    const fcmToken = String(req.body?.token || '').trim();
    if (fcmToken) {
      await pool.query("DELETE FROM fcm_tokens WHERE token = $1 AND admin_id = $2", [fcmToken, req.admin.id]);
    } else {
      await pool.query("DELETE FROM fcm_tokens WHERE role = 'admin' AND admin_id = $1", [req.admin.id]);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/me/ai-profile — Update logged-in admin's personal AI context & memory toggle
router.patch('/me/ai-profile', requireAdmin, async (req, res, next) => {
  try {
    const hasAbout = req.body?.ai_about_me !== undefined;
    const hasMemory = req.body?.ai_memory_enabled !== undefined;
    const nextAbout = hasAbout
      ? String(req.body.ai_about_me || '').trim().slice(0, 2000)
      : (req.admin.ai_about_me || '');
    const nextMemory = hasMemory
      ? Boolean(req.body.ai_memory_enabled)
      : Boolean(req.admin.ai_memory_enabled);

    const { rows } = await pool.query(
      `UPDATE admins SET ai_about_me = $1, ai_memory_enabled = $2 WHERE id = $3 RETURNING ${ADMIN_SELECT_COLS}`,
      [nextAbout, nextMemory, req.admin.id]
    );
    res.json({ admin: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

