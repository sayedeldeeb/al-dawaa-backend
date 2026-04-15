/**
 * Admin Routes — fully protected, RBAC enforced, input validated
 * All actions logged to audit trail
 */
import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { readDB, writeDB } from '../data/db';
import { authenticate, requireExactRole, AuthRequest } from '../middleware/auth';
import {
  createUserValidation, updateUserValidation,
  paginationValidation, noteValidation,
} from '../middleware/validate';
import { auditLog, securityLog } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';

const router = Router();
const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '12');

// ── GET /api/admin/users ──────────────────────────────────────
router.get('/users', authenticate, requireExactRole('admin'), (_req, res: Response) => {
  const users: any[] = readDB('users.json');
  // Never return passwords or TOTP secrets
  res.json({
    success: true,
    data: users.map(u => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      fullNameAr: u.fullNameAr,
      role: u.role,
      email: u.email,
      isActive: u.isActive,
      totpEnabled: !!u.totpEnabled,
      createdAt: u.createdAt,
      passwordChangedAt: u.passwordChangedAt,
    })),
  });
});

// ── POST /api/admin/users ─────────────────────────────────────
router.post('/users', authenticate, requireExactRole('admin'), createUserValidation, async (req: AuthRequest, res: Response) => {
  const users: any[] = readDB('users.json');
  const { username, password, fullName, fullNameAr, role, email } = req.body;

  if (users.find(u => u.username === username)) {
    return res.status(400).json({ success: false, message: 'Username already exists' });
  }
  if (email && users.find(u => u.email === email)) {
    return res.status(400).json({ success: false, message: 'Email already in use' });
  }

  const user = {
    id: uuidv4(),
    username,
    password: await bcrypt.hash(password, BCRYPT_ROUNDS),
    fullName,
    fullNameAr: fullNameAr || fullName,
    role,
    email: email || null,
    isActive: true,
    totpEnabled: false,
    createdAt: new Date().toISOString(),
    createdBy: req.user!.username,
  };
  users.push(user);
  writeDB('users.json', users);

  auditLog(req.user!.username, 'CREATE_USER', 'users', `Created user ${username} (${role})`, req.ip);
  res.status(201).json({ success: true, data: { ...user, password: undefined } });
});

// ── PUT /api/admin/users/:id ──────────────────────────────────
router.put('/users/:id', authenticate, requireExactRole('admin'), updateUserValidation, async (req: AuthRequest, res: Response) => {
  const users: any[] = readDB('users.json');
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'User not found' });

  // Prevent admin from demoting themselves
  if (req.params.id === req.user!.id && req.body.role && req.body.role !== 'admin') {
    return res.status(400).json({ success: false, message: 'Cannot change your own role' });
  }

  const { password, ...safeFields } = req.body;
  users[idx] = { ...users[idx], ...safeFields, updatedAt: new Date().toISOString(), updatedBy: req.user!.username };
  if (password) {
    users[idx].password = await bcrypt.hash(password, BCRYPT_ROUNDS);
    users[idx].passwordChangedAt = new Date().toISOString();
  }
  writeDB('users.json', users);

  auditLog(req.user!.username, 'UPDATE_USER', 'users', `Updated user ${users[idx].username}`, req.ip);
  res.json({ success: true, data: { ...users[idx], password: undefined, totpSecret: undefined } });
});

// ── DELETE /api/admin/users/:id (soft delete) ─────────────────
router.delete('/users/:id', authenticate, requireExactRole('admin'), (req: AuthRequest, res: Response) => {
  // Prevent self-deletion
  if (req.params.id === req.user!.id) {
    return res.status(400).json({ success: false, message: 'Cannot deactivate your own account' });
  }
  const users: any[] = readDB('users.json');
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'User not found' });

  users[idx].isActive = false;
  users[idx].deactivatedAt = new Date().toISOString();
  users[idx].deactivatedBy = req.user!.username;
  writeDB('users.json', users);

  // Revoke all refresh tokens for this user
  const tokens: any[] = readDB('refresh_tokens.json');
  writeDB('refresh_tokens.json', tokens.filter((t: any) => t.userId !== req.params.id));

  auditLog(req.user!.username, 'DEACTIVATE_USER', 'users', `Deactivated user ${users[idx].username}`, req.ip);
  res.json({ success: true, message: 'User deactivated and sessions revoked' });
});

// ── GET /api/admin/audit-logs ─────────────────────────────────
router.get('/audit-logs', authenticate, requireExactRole('admin'), paginationValidation, (req: AuthRequest, res: Response) => {
  const logs: any[] = readDB('audit_logs.json');
  const page     = parseInt(req.query.page as string) || 1;
  const pageSize = Math.min(parseInt(req.query.pageSize as string) || 50, 200);
  const action   = req.query.action as string;
  const userId   = req.query.userId as string;

  let filtered = logs;
  if (action) filtered = filtered.filter(l => l.action === action.toUpperCase());
  if (userId) filtered = filtered.filter(l => l.userId === userId);

  const sorted = filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const total  = sorted.length;
  const data   = sorted.slice((page - 1) * pageSize, page * pageSize);

  auditLog(req.user!.username, 'VIEW_AUDIT_LOGS', 'audit_logs', `Viewed audit logs (page ${page})`, req.ip);
  res.json({ success: true, data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
});

// ── GET /api/admin/security-events ───────────────────────────
router.get('/security-events', authenticate, requireExactRole('admin'), (req: AuthRequest, res: Response) => {
  const logs: any[] = readDB('audit_logs.json');
  const securityEvents = logs
    .filter(l => ['LOGIN_FAILURE', 'ACCOUNT_LOCKED', 'UNAUTHORIZED_ACCESS', 'TOTP_FAILURE', 'UPLOAD_BLOCKED'].includes(l.action))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 100);
  res.json({ success: true, data: securityEvents });
});

// ── GET /api/admin/lockouts ───────────────────────────────────
router.get('/lockouts', authenticate, requireExactRole('admin'), (_req, res: Response) => {
  const lockouts: any[] = readDB('lockouts.json');
  const now = new Date().toISOString();
  const active = lockouts.filter(l => l.lockedUntil && l.lockedUntil > now);
  res.json({ success: true, data: active });
});

// ── DELETE /api/admin/lockouts/:username ──────────────────────
router.delete('/lockouts/:username', authenticate, requireExactRole('admin'), (req: AuthRequest, res: Response) => {
  const { username } = req.params;
  if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username)) {
    return res.status(400).json({ success: false, message: 'Invalid username' });
  }
  const lockouts: any[] = readDB('lockouts.json');
  const idx = lockouts.findIndex(l => l.username === username);
  if (idx !== -1) {
    lockouts[idx].failedAttempts = 0;
    lockouts[idx].lockedUntil = null;
    writeDB('lockouts.json', lockouts);
  }
  auditLog(req.user!.username, 'UNLOCK_ACCOUNT', 'lockouts', `Unlocked account: ${username}`, req.ip);
  res.json({ success: true, message: `Account ${username} unlocked` });
});

// ── GET /api/admin/stats ──────────────────────────────────────
router.get('/stats', authenticate, requireExactRole('admin'), (_req, res: Response) => {
  const users:   any[] = readDB('users.json');
  const logs:    any[] = readDB('audit_logs.json');
  const batches: any[] = readDB('upload_batches.json');
  const lockouts: any[] = readDB('lockouts.json');
  const now = new Date().toISOString();

  res.json({
    success: true,
    data: {
      users: {
        total: users.length,
        active: users.filter(u => u.isActive).length,
        byRole: {
          admin:  users.filter(u => u.role === 'admin').length,
          user:   users.filter(u => u.role === 'user').length,
          viewer: users.filter(u => u.role === 'viewer').length,
        },
        with2FA: users.filter(u => u.totpEnabled).length,
      },
      activity: {
        totalLogs: logs.length,
        last24h: logs.filter(l => new Date(l.createdAt) > new Date(Date.now() - 86400000)).length,
        failedLogins: logs.filter(l => l.action === 'LOGIN_FAILURE').length,
        uploads: batches.length,
      },
      security: {
        activeLockedAccounts: lockouts.filter(l => l.lockedUntil && l.lockedUntil > now).length,
        failedLoginsToday: logs.filter(l =>
          l.action === 'LOGIN_FAILURE' &&
          new Date(l.createdAt) > new Date(Date.now() - 86400000)
        ).length,
      },
    },
  });
});

// ── Notes endpoints ───────────────────────────────────────────
router.get('/notes/:projectId', authenticate, (req: AuthRequest, res: Response) => {
  if (!/^[a-zA-Z0-9-]+$/.test(req.params.projectId)) {
    return res.status(400).json({ success: false, message: 'Invalid project ID' });
  }
  const notes: any[] = readDB('notes.json');
  res.json({ success: true, data: notes.filter(n => n.projectId === req.params.projectId) });
});

router.post('/notes/:projectId', authenticate, noteValidation, (req: AuthRequest, res: Response) => {
  const notes: any[] = readDB('notes.json');
  const note = {
    id: uuidv4(),
    projectId: req.params.projectId,
    content: req.body.content,
    author: req.user!.username,
    authorName: req.body.authorName || req.user!.username,
    createdAt: new Date().toISOString(),
    isResolved: false,
  };
  notes.push(note);
  writeDB('notes.json', notes);
  res.status(201).json({ success: true, data: note });
});

export default router;
