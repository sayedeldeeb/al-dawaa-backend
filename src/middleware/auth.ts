/**
 * Authentication & Authorization Middleware
 * JWT with Access + Refresh token pattern
 * RBAC: admin > user > viewer
 */
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { readDB, writeDB } from '../data/db';
import { securityLog } from '../utils/logger';

// ── JWT Configuration ─────────────────────────────────────────
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;

if (!JWT_SECRET || JWT_SECRET === 'aldawaa-secret-2026') {
  console.error('🚨 CRITICAL: JWT_SECRET is not set or uses insecure default!');
  if (process.env.NODE_ENV === 'production') process.exit(1);
}

export const JWT_SECRET_KEY = JWT_SECRET || 'dev-only-insecure-secret-change-me';
export const JWT_REFRESH_KEY = JWT_REFRESH_SECRET || 'dev-only-refresh-secret-change-me';

// ── Role Hierarchy ────────────────────────────────────────────
export const ROLES = {
  ADMIN:  'admin',
  USER:   'user',
  VIEWER: 'viewer',
} as const;

const ROLE_WEIGHTS: Record<string, number> = {
  admin:  3,
  user:   2,
  viewer: 1,
};

// ── Token Types ───────────────────────────────────────────────
export interface JwtPayload {
  id: string;
  username: string;
  role: string;
  type: 'access' | 'refresh';
}

export interface AuthRequest extends Request {
  user?: JwtPayload;
}

// ── Access Token Generation ───────────────────────────────────
export function generateAccessToken(payload: Omit<JwtPayload, 'type'>): string {
  return jwt.sign(
    { ...payload, type: 'access' },
    JWT_SECRET_KEY,
    { expiresIn: 900, issuer: 'al-dawaa', audience: 'al-dawaa-client' } // 15 minutes
  );
}

// ── Refresh Token Generation ──────────────────────────────────
export function generateRefreshToken(payload: Omit<JwtPayload, 'type'>): string {
  return jwt.sign(
    { ...payload, type: 'refresh' },
    JWT_REFRESH_KEY,
    { expiresIn: 604800, issuer: 'al-dawaa' } // 7 days
  );
}

// ── Token Blacklist (for logout invalidation) ─────────────────
interface BlacklistedToken {
  jti: string;
  exp: number;
  blacklistedAt: string;
}

export function blacklistToken(token: string): void {
  try {
    const decoded = jwt.decode(token) as jwt.JwtPayload;
    if (!decoded?.jti) return;
    const list: BlacklistedToken[] = readDB('token_blacklist.json');
    // Clean expired entries first
    const now = Math.floor(Date.now() / 1000);
    const active = list.filter(t => t.exp > now);
    active.push({ jti: decoded.jti, exp: decoded.exp || 0, blacklistedAt: new Date().toISOString() });
    writeDB('token_blacklist.json', active);
  } catch { /* ignore */ }
}

export function isTokenBlacklisted(token: string): boolean {
  try {
    const decoded = jwt.decode(token) as jwt.JwtPayload;
    if (!decoded?.jti) return false;
    const list: BlacklistedToken[] = readDB('token_blacklist.json');
    return list.some(t => t.jti === decoded.jti);
  } catch { return false; }
}

// ── Authenticate Middleware ───────────────────────────────────
export function authenticate(req: AuthRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }
  const token = auth.split(' ')[1];

  try {
    // Check blacklist first
    if (isTokenBlacklisted(token)) {
      res.status(401).json({ success: false, message: 'Token has been revoked' });
      return;
    }

    const payload = jwt.verify(token, JWT_SECRET_KEY, {
      issuer: 'al-dawaa',
      audience: 'al-dawaa-client',
    }) as JwtPayload;

    if (payload.type !== 'access') {
      res.status(401).json({ success: false, message: 'Invalid token type' });
      return;
    }

    // Verify user still exists and is active
    const users: any[] = readDB('users.json');
    const user = users.find(u => u.id === payload.id && u.isActive);
    if (!user) {
      res.status(401).json({ success: false, message: 'User not found or deactivated' });
      return;
    }

    req.user = payload;
    next();
  } catch (err: any) {
    const isExpired = err.name === 'TokenExpiredError';
    securityLog('AUTH_FAILURE', {
      ip: req.ip,
      reason: err.name,
      path: req.path,
    });
    res.status(401).json({
      success: false,
      message: isExpired ? 'Token expired' : 'Invalid token',
      code: isExpired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
    });
  }
}

// ── Require Role Middleware ───────────────────────────────────
export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    const userWeight = ROLE_WEIGHTS[req.user.role] || 0;
    const hasAccess = roles.some(role => ROLE_WEIGHTS[role] <= userWeight);
    if (!hasAccess) {
      securityLog('AUTHORIZATION_FAILURE', {
        userId: req.user.id,
        userRole: req.user.role,
        requiredRoles: roles,
        path: req.path,
      });
      res.status(403).json({ success: false, message: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

// ── Require Exact Role ────────────────────────────────────────
export function requireExactRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      securityLog('AUTHORIZATION_FAILURE', {
        userId: req.user?.id,
        userRole: req.user?.role,
        requiredRoles: roles,
        path: req.path,
      });
      res.status(403).json({ success: false, message: 'Access denied' });
      return;
    }
    next();
  };
}

// ── Optional Auth (sets user if token present but doesn't fail) ─
export function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return next();
  try {
    const token = auth.split(' ')[1];
    if (!isTokenBlacklisted(token)) {
      req.user = jwt.verify(token, JWT_SECRET_KEY, {
        issuer: 'al-dawaa',
        audience: 'al-dawaa-client',
      }) as JwtPayload;
    }
  } catch { /* ignore */ }
  next();
}
