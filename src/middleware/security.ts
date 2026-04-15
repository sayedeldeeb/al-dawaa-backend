/**
 * Security Headers & CORS Middleware
 * Uses Helmet.js for comprehensive HTTP security headers
 */
import helmet from 'helmet';
import cors from 'cors';
import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';

// ── CORS Configuration ────────────────────────────────────────
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map(o => o.trim());

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman in dev)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    logger.warn({ event: 'CORS_BLOCKED', origin });
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true,                     // Allow cookies
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining'],
  maxAge: 86400,                         // Preflight cache 24h
});

// ── Helmet Security Headers ───────────────────────────────────
export const helmetMiddleware = helmet({
  // Strict Content Security Policy
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],   // inline needed for React CDN approach
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'none'"],
      frameSrc: ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
  // Prevent MIME type sniffing
  noSniff: true,
  // Clickjacking protection
  frameguard: { action: 'deny' },
  // Remove X-Powered-By header
  hidePoweredBy: true,
  // HSTS — force HTTPS
  hsts: {
    maxAge: 31536000,        // 1 year
    includeSubDomains: true,
    preload: true,
  },
  // XSS filter (legacy browsers)
  xssFilter: true,
  // Referrer policy
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  // Permissions policy
  permittedCrossDomainPolicies: { permittedPolicies: 'none' },
});

// ── CSRF Protection (Double Submit Cookie) ────────────────────
import crypto from 'crypto';

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  // Skip CSRF for safe methods
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  // Skip CSRF for API token-authenticated requests (JWT in Authorization header)
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return next();
  }
  // Check CSRF token for cookie-based sessions
  const csrfCookie = (req.cookies as Record<string, string>)?.['_csrf'];
  const csrfHeader = req.headers['x-csrf-token'] as string;
  if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
    res.status(403).json({ success: false, message: 'CSRF token validation failed' });
    return;
  }
  next();
}

/** Generate and set CSRF token cookie */
export function setCsrfToken(req: Request, res: Response, next: NextFunction): void {
  if (!req.cookies?.['_csrf']) {
    const token = crypto.randomBytes(32).toString('hex');
    res.cookie('_csrf', token, {
      httpOnly: false,   // Must be readable by JS for double-submit
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 86400000,  // 24h
    });
  }
  next();
}

// ── Request Sanitization ─────────────────────────────────────
import xss from 'xss';

/** Deep-sanitize all string values in an object against XSS */
function deepSanitize(obj: unknown): unknown {
  if (typeof obj === 'string') return xss(obj);
  if (Array.isArray(obj)) return obj.map(deepSanitize);
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([k, v]) => [k, deepSanitize(v)])
    );
  }
  return obj;
}

export function sanitizeInputs(req: Request, _res: Response, next: NextFunction): void {
  if (req.body) req.body = deepSanitize(req.body);
  if (req.query) req.query = deepSanitize(req.query) as Record<string, string | string[]>;
  next();
}

// ── Force HTTPS ───────────────────────────────────────────────
export function forceHttps(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV !== 'production') return next();
  const proto = req.headers['x-forwarded-proto'] as string;
  if (proto && proto !== 'https') {
    return res.redirect(301, `https://${req.hostname}${req.originalUrl}`);
  }
  next();
}

// ── Request Logger ────────────────────────────────────────────
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  const { method, originalUrl, ip } = req;
  const ua = req.headers['user-agent'] || 'unknown';

  res.on('finish', () => {
    const ms = Date.now() - start;
    const { statusCode } = res;
    const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
    logger[level]({
      event: 'HTTP_REQUEST',
      method,
      url: originalUrl,
      status: statusCode,
      duration: `${ms}ms`,
      ip: anonymizeIp(ip),
      ua: ua.substring(0, 100),
    });
  });
  next();
}

/** Anonymize last octet of IPv4 for GDPR compliance */
function anonymizeIp(ip: string): string {
  if (!ip) return 'unknown';
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.xxx`;
  return ip;
}
