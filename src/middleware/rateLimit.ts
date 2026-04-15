/**
 * Rate Limiting Middleware
 * Protects against brute-force, DDoS, and API abuse
 */
import rateLimit from 'express-rate-limit';
import { Request, Response } from 'express';
import { readDB, writeDB } from '../data/db';
import { securityLog } from '../utils/logger';

// ── General API Rate Limit ────────────────────────────────────
/** 100 requests per 15 minutes per IP for all APIs */
export const apiRateLimit = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),  // 15 min
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again later.' },
  handler: (req: Request, res: Response) => {
    securityLog('RATE_LIMIT_HIT', {
      ip: req.ip,
      path: req.path,
      method: req.method,
    });
    res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });
  },
});

// ── Strict Login Rate Limit ───────────────────────────────────
/** 5 login attempts per 15 minutes per IP → lock */
export const loginRateLimit = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),
  max: parseInt(process.env.LOGIN_RATE_LIMIT_MAX || '5'),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,   // Only count failed attempts
  handler: (req: Request, res: Response) => {
    securityLog('LOGIN_RATE_LIMIT', {
      ip: req.ip,
      username: req.body?.username,
    });
    res.status(429).json({
      success: false,
      message: 'Too many login attempts. Please wait 15 minutes before trying again.',
      retryAfter: '15 minutes',
    });
  },
});

// ── Upload Rate Limit ─────────────────────────────────────────
/** Max 20 file uploads per hour per user */
export const uploadRateLimit = rateLimit({
  windowMs: 3600000,  // 1 hour
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    // Rate limit by user ID (from JWT) not IP
    const user = (req as any).user;
    return user?.id || req.ip || 'unknown';
  },
  message: { success: false, message: 'Upload limit reached. Maximum 20 uploads per hour.' },
});

// ── Account Lockout (Persistent, survives restarts) ───────────
interface LockoutRecord {
  username: string;
  failedAttempts: number;
  lockedUntil: string | null;
  lastAttempt: string;
}

const MAX_ATTEMPTS = parseInt(process.env.LOGIN_RATE_LIMIT_MAX || '5');
const LOCKOUT_MS = parseInt(process.env.LOGIN_LOCKOUT_MINUTES || '15') * 60 * 1000;

export function checkAccountLockout(username: string): { locked: boolean; remainingMs?: number } {
  const records: LockoutRecord[] = readDB('lockouts.json');
  const record = records.find(r => r.username === username);
  if (!record) return { locked: false };

  if (record.lockedUntil) {
    const lockedUntil = new Date(record.lockedUntil).getTime();
    const now = Date.now();
    if (now < lockedUntil) {
      return { locked: true, remainingMs: lockedUntil - now };
    }
    // Lock expired — reset
    record.failedAttempts = 0;
    record.lockedUntil = null;
    writeDB('lockouts.json', records);
  }
  return { locked: false };
}

export function recordFailedLogin(username: string, ip: string): void {
  const records: LockoutRecord[] = readDB('lockouts.json');
  const idx = records.findIndex(r => r.username === username);
  const now = new Date().toISOString();

  if (idx === -1) {
    records.push({ username, failedAttempts: 1, lockedUntil: null, lastAttempt: now });
  } else {
    records[idx].failedAttempts += 1;
    records[idx].lastAttempt = now;

    if (records[idx].failedAttempts >= MAX_ATTEMPTS) {
      records[idx].lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
      securityLog('ACCOUNT_LOCKED', {
        username,
        ip,
        failedAttempts: records[idx].failedAttempts,
        lockedUntil: records[idx].lockedUntil,
      });
    }
  }
  writeDB('lockouts.json', records);
}

export function clearFailedLogins(username: string): void {
  const records: LockoutRecord[] = readDB('lockouts.json');
  const idx = records.findIndex(r => r.username === username);
  if (idx !== -1) {
    records[idx].failedAttempts = 0;
    records[idx].lockedUntil = null;
    writeDB('lockouts.json', records);
  }
}
