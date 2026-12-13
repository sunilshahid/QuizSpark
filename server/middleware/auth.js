const jwt = require('jsonwebtoken');
const { pool } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_insecure_change_me_in_production';

function signAdminToken(admin) {
  return jwt.sign(
    { adminId: admin.id, email: admin.email },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

async function requireAdmin(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const { rows } = await pool.query(
      `SELECT id, name, email, can_upload, can_manage_bank, can_create_tests,
              can_view_test_results, can_view_data, can_create_admin, can_use_ai, can_use_bookly_lm,
              ai_about_me, ai_memory_enabled, is_super_admin
       FROM admins WHERE id = $1`,
      [decoded.adminId]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Admin account no longer exists.' });
    }

    req.admin = rows[0];
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired admin session.' });
  }
}

function requirePermission(permissionField) {
  return (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    if (req.admin.is_super_admin || req.admin[permissionField]) {
      return next();
    }
    return res.status(403).json({
      error: `Access denied: missing '${permissionField}' permission.`,
    });
  };
}

function requireAnyPermission(...permissionFields) {
  return (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    if (req.admin.is_super_admin || permissionFields.some((f) => req.admin[f])) {
      return next();
    }
    return res.status(403).json({
      error: `Access denied: requires one of [${permissionFields.join(', ')}].`,
    });
  };
}

module.exports = { signAdminToken, requireAdmin, requirePermission, requireAnyPermission };
