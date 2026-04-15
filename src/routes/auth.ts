/**
 * Authentication Routes
 * - POST /api/auth/login       — Login with username + password (+ 2FA if admin)
 * - POST /api/auth/refresh     — Get new access token using refresh token
 * - POST /api/auth/logout      — Invalidate tokens
 * - GET  /api/auth/me          — Get current user info
 * - POST /api/auth/change-password
 * - POST /api/auth/2fa/setup   — Begin 2FA enrollment (admin only)
 * - POST /api/auth/2fa/verify  — Complete 2FA enrollment
 * - POST /api/auth/2fa/disable — Disable 2FA (admin only)
 */
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { readDB, writeDB } from '../data/db';
import {
  authenticate, AuthRequest,
  generateAccessToken, generateRefreshToken,
  blacklistToken, JWT_REFRESH_KEY,
  JwtPayload,
} from '../middleware/auth';
import {
  loginRateLimit,
  checkAccountLockout, recordFailedLogin, clearFailedLogins,
} from '../middleware/rateLimit';
import {
  loginValidation, changePasswordValidation, totpValidation,
} from '../middleware/validate';
import {
  generateTOTPSecret, verifyTOTP, enableTOTP, disableTOTP, hasTOTPEnabled,
} from '../services/totpService';
import { securityLog, auditLog } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';

const router = Router();
const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '12');

// ── POST /api/auth/login ──────────────────────────────────────
router.post('/login', loginRateLimit, loginValidation, async (req: Request, res: Response) => {
  const { username, password, totpToken } = req.body;
  const ip = req.ip || 'unknown';

  // Check account lockout
  const lockout = checkAccountLockout(username);
  if (lockout.locked) {
    const minutesLeft = Math.ceil((lockout.remainingMs || 0) / 60000);
    securityLog('LOGIN_LOCKED', { username, ip });
    return res.status(429).json({
      success: false,
      message: `Account locked. Try again in ${minutesLeft} minute(s).`,
      retryAfterMinutes: minutesLeft,
    });
  }

  // Find user
  const users: any[] = readDB('users.json');
  const user = users.find(u => u.username === username);

  // Timing-safe: always compare (prevent username enumeration)
  const dummyHash = '$2a$12$invalidhashforcomparison000000000000000000000000000';
  const hashToCompare = user?.password || dummyHash;
  const passwordValid = await bcrypt.compare(password, hashToCompare);

  if (!user || !user.isActive || !passwordValid) {
    recordFailedLogin(username, ip);
    securityLog('LOGIN_FAILURE', { username, ip, reason: !user ? 'user_not_found' : !user.isActive ? 'inactive' : 'wrong_password' });

    // Generic message to prevent enumeration
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  // 2FA check for admin users
  if (hasTOTPEnabled(username)) {
    if (!totpToken) {
      return res.status(200).json({
        success: false,
        requiresTOTP: true,
        message: '2FA token required',
      });
    }
    if (!verifyTOTP(username, totpToken)) {
      recordFailedLogin(username, ip);
      securityLog('TOTP_LOGIN_FAILURE', { username, ip });
      return res.status(401).json({ success: false, message: 'Invalid 2FA token' });
    }
  }

  // Successful login — reset lockout
  clearFailedLogins(username);

  const tokenPayload: Omit<JwtPayload, 'type'> = {
    id: user.id,
    username: user.username,
    role: user.role,
  };

  const accessToken  = generateAccessToken(tokenPayload);
  const refreshToken = generateRefreshToken(tokenPayload);

  // Store refresh token hash (not plaintext)
  const refreshTokens: any[] = readDB('refresh_tokens.json');
  refreshTokens.push({
    id: uuidv4(),
    userId: user.id,
    tokenHash: require('crypto').createHash('sha256').update(refreshToken).digest('hex'),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ip,
  });
  // Keep max 5 refresh tokens per user
  const userTokens = refreshTokens.filter((t: any) => t.userId === user.id);
  if (userTokens.length > 5) {
    const oldest = userTokens.sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())[0];
    const idx = refreshTokens.findIndex((t: any) => t.id === oldest.id);
    if (idx !== -1) refreshTokens.splice(idx, 1);
  }
  writeDB('refresh_tokens.json', refreshTokens);

  // Audit log
  const logs: any[] = readDB('audit_logs.json');
  logs.push({
    id: uuidv4(),
    userId: user.username,
    action: 'LOGIN',
    resource: 'auth',
    detail: `${user.username} logged in successfully`,
    ip,
    userAgent: req.headers['user-agent']?.substring(0, 200) || 'unknown',
    createdAt: new Date().toISOString(),
  });
  writeDB('audit_logs.json', logs);
  auditLog(user.username, 'LOGIN', 'auth', 'User logged in', ip);

  // Set refresh token in HTTP-only cookie
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth/refresh',
  });

  res.json({
    success: true,
    data: {
      accessToken,
      expiresIn: 900, // 15 minutes in seconds
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        fullNameAr: user.fullNameAr,
        role: user.role,
        email: user.email,
        totpEnabled: !!user.totpEnabled,
      },
    },
  });
});

// ── POST /api/auth/refresh ────────────────────────────────────
router.post('/refresh', (req: Request, res: Response) => {
  // Accept refresh token from cookie OR body
  const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
  if (!refreshToken) {
    return res.status(401).json({ success: false, message: 'Refresh token required' });
  }

  try {
    const payload = jwt.verify(refreshToken, JWT_REFRESH_KEY, { issuer: 'al-dawaa' }) as JwtPayload;
    if (payload.type !== 'refresh') throw new Error('Invalid token type');

    // Verify token hash is in our store (wasn't revoked)
    const crypto = require('crypto');
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const stored: any[] = readDB('refresh_tokens.json');
    const record = stored.find((t: any) => t.tokenHash === tokenHash && t.userId === payload.id);
    if (!record) {
      securityLog('REFRESH_TOKEN_REUSE', { userId: payload.id, ip: req.ip });
      return res.status(401).json({ success: false, message: 'Refresh token invalid or revoked' });
    }

    // Verify user still active
    const users: any[] = readDB('users.json');
    const user = users.find(u => u.id === payload.id && u.isActive);
    if (!user) return res.status(401).json({ success: false, message: 'User not found' });

    // Issue new access token
    const newAccessToken = generateAccessToken({
      id: user.id,
      username: user.username,
      role: user.role,
    });

    res.json({ success: true, data: { accessToken: newAccessToken, expiresIn: 900 } });
  } catch {
    res.status(401).json({ success: false, message: 'Invalid or expired refresh token', code: 'REFRESH_INVALID' });
  }
});

// ── POST /api/auth/logout ─────────────────────────────────────
router.post('/logout', authenticate, (req: AuthRequest, res: Response) => {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    blacklistToken(auth.split(' ')[1]);
  }

  // Revoke refresh token
  const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
  if (refreshToken) {
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const tokens: any[] = readDB('refresh_tokens.json');
    writeDB('refresh_tokens.json', tokens.filter((t: any) => t.tokenHash !== hash));
  }

  res.clearCookie('refreshToken', { path: '/api/auth/refresh' });

  const logs: any[] = readDB('audit_logs.json');
  logs.push({
    id: uuidv4(),
    userId: req.user!.username,
    action: 'LOGOUT',
    resource: 'auth',
    detail: `${req.user!.username} logged out`,
    ip: req.ip,
    createdAt: new Date().toISOString(),
  });
  writeDB('audit_logs.json', logs);

  res.json({ success: true, message: 'Logged out successfully' });
});

// ── GET /api/auth/me ──────────────────────────────────────────
router.get('/me', authenticate, (req: AuthRequest, res: Response) => {
  const users: any[] = readDB('users.json');
  const user = users.find(u => u.id === req.user!.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });
  res.json({
    success: true,
    data: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      fullNameAr: user.fullNameAr,
      role: user.role,
      email: user.email,
      totpEnabled: !!user.totpEnabled,
      createdAt: user.createdAt,
    },
  });
});

// ── POST /api/auth/change-password ────────────────────────────
router.post('/change-password', authenticate, changePasswordValidation, async (req: AuthRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body;
  const users: any[] = readDB('users.json');
  const idx = users.findIndex(u => u.id === req.user!.id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'User not found' });

  const valid = await bcrypt.compare(currentPassword, users[idx].password);
  if (!valid) {
    securityLog('PASSWORD_CHANGE_WRONG_CURRENT', { userId: req.user!.id, ip: req.ip });
    return res.status(400).json({ success: false, message: 'Current password is incorrect' });
  }

  users[idx].password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  users[idx].passwordChangedAt = new Date().toISOString();
  writeDB('users.json', users);

  auditLog(req.user!.username, 'PASSWORD_CHANGE', 'auth', 'Password changed', req.ip);
  res.json({ success: true, message: 'Password changed successfully' });
});

// ── POST /api/auth/2fa/setup ──────────────────────────────────
router.post('/2fa/setup', authenticate, async (req: AuthRequest, res: Response) => {
  if (req.user!.role !== 'admin') {
    return res.status(403).json({ success: false, message: '2FA setup is only available for admin users' });
  }
  const setup = await generateTOTPSecret(req.user!.username);
  // Store pending secret (not yet verified)
  const users: any[] = readDB('users.json');
  const idx = users.findIndex(u => u.id === req.user!.id);
  if (idx !== -1) {
    users[idx].totpPendingSecret = setup.secret;
    writeDB('users.json', users);
  }
  res.json({ success: true, data: { qrCode: setup.qrDataUrl, secret: setup.secret } });
});

// ── POST /api/auth/2fa/verify ─────────────────────────────────
router.post('/2fa/verify', authenticate, totpValidation, (req: AuthRequest, res: Response) => {
  const { token } = req.body;
  const users: any[] = readDB('users.json');
  const user = users.find(u => u.id === req.user!.id);

  if (!user?.totpPendingSecret) {
    return res.status(400).json({ success: false, message: 'No pending 2FA setup found. Call /2fa/setup first.' });
  }

  const enabled = enableTOTP(req.user!.id, user.totpPendingSecret, token);
  if (!enabled) {
    return res.status(400).json({ success: false, message: 'Invalid token. Please check your authenticator app.' });
  }

  // Clear pending secret
  const idx = users.findIndex(u => u.id === req.user!.id);
  delete users[idx].totpPendingSecret;
  writeDB('users.json', users);

  auditLog(req.user!.username, '2FA_ENABLED', 'auth', '2FA enabled', req.ip);
  res.json({ success: true, message: '2FA enabled successfully' });
});

// ── POST /api/auth/2fa/disable ────────────────────────────────
router.post('/2fa/disable', authenticate, totpValidation, (req: AuthRequest, res: Response) => {
  const { token } = req.body;
  if (!verifyTOTP(req.user!.username, token)) {
    return res.status(400).json({ success: false, message: 'Invalid TOTP token' });
  }
  disableTOTP(req.user!.id);
  auditLog(req.user!.username, '2FA_DISABLED', 'auth', '2FA disabled', req.ip);
  res.json({ success: true, message: '2FA disabled' });
});

export default router;
