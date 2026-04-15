const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const db     = require('../config/database');
const audit  = require('../utils/audit');

// POST /api/auth/login
async function login(req, res, next) {
  try {
    const { username, password } = req.body;

    const user = db.prepare(`
      SELECT id, username, password, full_name, full_name_ar, role, is_active
      FROM users WHERE username = ? COLLATE NOCASE
    `).get(username);

    if (!user) {
      return res.status(401).json({ success: false, message: 'بيانات الدخول غير صحيحة' });
    }
    if (!user.is_active) {
      return res.status(403).json({ success: false, message: 'الحساب موقوف. تواصل مع الإدارة.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'بيانات الدخول غير صحيحة' });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    audit({ userId: user.id, username: user.username, action: 'LOGIN', resource: 'auth', ip: req.ip });

    res.json({
      success: true,
      data: {
        token,
        user: {
          id:          user.id,
          username:    user.username,
          fullName:    user.full_name,
          fullNameAr:  user.full_name_ar,
          role:        user.role,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/me
function me(req, res, next) {
  try {
    const user = db.prepare(`
      SELECT id, username, full_name, full_name_ar, role, is_active, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);

    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    res.json({
      success: true,
      data: {
        id:         user.id,
        username:   user.username,
        fullName:   user.full_name,
        fullNameAr: user.full_name_ar,
        role:       user.role,
        isActive:   !!user.is_active,
        createdAt:  user.created_at,
      },
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/logout
function logout(req, res) {
  // JWT is stateless — client just discards the token
  // We log the action for audit purposes
  if (req.user) {
    audit({ userId: req.user.id, username: req.user.username, action: 'LOGOUT', resource: 'auth', ip: req.ip });
  }
  res.json({ success: true, message: 'Logged out successfully' });
}

module.exports = { login, me, logout };
