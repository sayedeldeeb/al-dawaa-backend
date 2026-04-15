const bcrypt = require('bcryptjs');
const db     = require('../config/database');
const genId  = require('../utils/id');
const audit  = require('../utils/audit');

// ── USERS ─────────────────────────────────────────────────────

// GET /api/admin/users
function listUsers(req, res, next) {
  try {
    const users = db.prepare(`
      SELECT id, username, full_name, full_name_ar, role, is_active, created_at
      FROM users ORDER BY created_at DESC
    `).all();
    res.json({ success: true, data: users });
  } catch (err) { next(err); }
}

// POST /api/admin/users
async function createUser(req, res, next) {
  try {
    const { username, password, fullName, fullNameAr, role } = req.body;

    const exists = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
    if (exists) return res.status(409).json({ success: false, message: 'Username already taken' });

    const hashed = await bcrypt.hash(password, 12);
    const id     = genId();

    db.prepare(`
      INSERT INTO users (id, username, password, full_name, full_name_ar, role)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, username, hashed, fullName || '', fullNameAr || '', role || 'viewer');

    audit({ userId: req.user.id, username: req.user.username, action: 'CREATE_USER', resource: 'users', resourceId: id, ip: req.ip });

    const user = db.prepare('SELECT id, username, full_name, full_name_ar, role, is_active, created_at FROM users WHERE id = ?').get(id);
    res.status(201).json({ success: true, data: user });
  } catch (err) { next(err); }
}

// PUT /api/admin/users/:id
async function updateUser(req, res, next) {
  try {
    const { id } = req.params;
    const { username, password, fullName, fullNameAr, role, isActive } = req.body;

    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ success: false, message: 'User not found' });

    // Check username conflict
    if (username) {
      const conflict = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?').get(username, id);
      if (conflict) return res.status(409).json({ success: false, message: 'Username already taken' });
    }

    let newHash = null;
    if (password) newHash = await bcrypt.hash(password, 12);

    db.prepare(`
      UPDATE users SET
        username    = COALESCE(?, username),
        password    = COALESCE(?, password),
        full_name   = COALESCE(?, full_name),
        full_name_ar = COALESCE(?, full_name_ar),
        role        = COALESCE(?, role),
        is_active   = COALESCE(?, is_active),
        updated_at  = datetime('now')
      WHERE id = ?
    `).run(username || null, newHash, fullName ?? null, fullNameAr ?? null, role || null,
           isActive !== undefined ? (isActive ? 1 : 0) : null, id);

    audit({ userId: req.user.id, username: req.user.username, action: 'UPDATE_USER', resource: 'users', resourceId: id, ip: req.ip });

    const user = db.prepare('SELECT id, username, full_name, full_name_ar, role, is_active, updated_at FROM users WHERE id = ?').get(id);
    res.json({ success: true, data: user });
  } catch (err) { next(err); }
}

// DELETE /api/admin/users/:id  (deactivate)
function deactivateUser(req, res, next) {
  try {
    const { id } = req.params;
    if (id === req.user.id) return res.status(400).json({ success: false, message: 'Cannot deactivate your own account' });

    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ success: false, message: 'User not found' });

    db.prepare("UPDATE users SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    audit({ userId: req.user.id, username: req.user.username, action: 'DEACTIVATE_USER', resource: 'users', resourceId: id, ip: req.ip });

    res.json({ success: true, message: 'User deactivated' });
  } catch (err) { next(err); }
}

// ── AUDIT LOGS ─────────────────────────────────────────────────

// GET /api/admin/audit-logs
function auditLogs(req, res, next) {
  try {
    const page     = parseInt(req.query.page)     || 1;
    const pageSize = parseInt(req.query.pageSize) || 30;
    const offset   = (page - 1) * pageSize;

    const total = db.prepare('SELECT COUNT(*) AS cnt FROM audit_logs').get()?.cnt || 0;
    const logs  = db.prepare(`
      SELECT id, user_id, username, action, resource, resource_id, details, ip_address, created_at
      FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(pageSize, offset);

    res.json({ success: true, data: logs, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) { next(err); }
}

// ── NOTES ──────────────────────────────────────────────────────

// GET /api/admin/notes/:projectId
function getNotes(req, res, next) {
  try {
    const notes = db.prepare(`
      SELECT id, content, author_name, created_at
      FROM notes WHERE project_id = ? ORDER BY created_at DESC
    `).all(req.params.projectId);
    res.json({ success: true, data: notes });
  } catch (err) { next(err); }
}

// POST /api/admin/notes/:projectId
function addNote(req, res, next) {
  try {
    const { projectId } = req.params;
    const { content, authorName } = req.body;
    const id = genId();

    db.prepare(`
      INSERT INTO notes (id, project_id, content, author_name) VALUES (?, ?, ?, ?)
    `).run(id, projectId, content, authorName || req.user.username);

    audit({ userId: req.user.id, username: req.user.username, action: 'ADD_NOTE', resource: 'notes', resourceId: id, ip: req.ip });

    const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    res.status(201).json({ success: true, data: note });
  } catch (err) { next(err); }
}

module.exports = { listUsers, createUser, updateUser, deactivateUser, auditLogs, getNotes, addNote };
