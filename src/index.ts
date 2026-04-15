/**
 * AL-Dawaa Analytics Platform — Secure Backend Server v2.0
 * Security: JWT/RBAC, Helmet, Rate Limiting, XSS/CSRF, 2FA, Audit Logs
 */
import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';

// Security Middleware
import {
  helmetMiddleware, corsMiddleware,
  sanitizeInputs, forceHttps, requestLogger,
} from './middleware/security';
import { apiRateLimit } from './middleware/rateLimit';

// Routes
import authRoutes    from './routes/auth';
import projectRoutes from './routes/projects';
import dataRoutes    from './routes/data';
import uploadRoutes  from './routes/upload';
import adminRoutes   from './routes/admin';

import { logger } from './utils/logger';

// ── Startup Safety Check ──────────────────────────────────────
if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'aldawaa-secret-2026') {
  logger.error('CRITICAL: JWT_SECRET not configured or using insecure default!');
  if (process.env.NODE_ENV === 'production') process.exit(1);
}

const app  = express();
const PORT = parseInt(process.env.PORT || '3001', 10);

// Ensure required directories exist
['../uploads', '../data', '../logs'].forEach(dir => {
  const p = path.join(__dirname, dir);
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
});

// Trust proxy (correct client IPs behind Render/Nginx/Cloudflare)
app.set('trust proxy', 1);

// ════════════════════════════════════════════════════
// SECURITY MIDDLEWARE STACK (order is critical)
// ════════════════════════════════════════════════════
app.use(forceHttps);            // 1. HTTP → HTTPS redirect
app.use(helmetMiddleware);       // 2. Security headers (CSP, HSTS, X-Frame-Options…)
app.use(corsMiddleware);         // 3. CORS whitelist
app.use(cookieParser());         // 4. Parse cookies (refresh tokens)
app.use(requestLogger);          // 5. Structured request logging
app.use(apiRateLimit);           // 6. 100 req/15min per IP

// Body parsing with strict limits
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// XSS sanitization on ALL inputs (body + query)
app.use(sanitizeInputs);

// ════════════════════════════════════════════════════
// API ROUTES (all protected by auth middleware)
// ════════════════════════════════════════════════════
app.use('/api/auth',     authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/data',     dataRoutes);
app.use('/api/upload',   uploadRoutes);
app.use('/api/admin',    adminRoutes);

// Public health check
app.get('/api/health', (_req, res) => res.json({
  status: 'ok',
  platform: 'AL-Dawaa Analytics Platform',
  version: '2.0.0',
  security: 'enabled',
  timestamp: new Date().toISOString(),
}));

// 404
app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint not found' });
});

// Global Error Handler — never exposes internals in production
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ success: false, message: `File too large. Max: ${process.env.MAX_FILE_SIZE_MB || 10}MB` });
  }
  if (err.message?.includes('not allowed by CORS')) {
    return res.status(403).json({ success: false, message: 'Cross-origin request blocked' });
  }
  logger.error({ event: 'UNHANDLED_ERROR', message: err.message });
  const isDev = process.env.NODE_ENV !== 'production';
  res.status(err.status || 500).json({
    success: false,
    message: isDev ? err.message : 'Internal server error',
  });
});

app.listen(PORT, () => {
  logger.info({ event: 'SERVER_START', port: PORT, env: process.env.NODE_ENV });
  console.log(`\n🔒 AL-Dawaa Secure Backend v2.0`);
  console.log(`🚀 Port: ${PORT} | ENV: ${process.env.NODE_ENV}`);
  console.log(`🛡️  Helmet ✓ CORS ✓ Rate Limit ✓ JWT ✓ 2FA ✓ XSS ✓\n`);
});

export default app;
