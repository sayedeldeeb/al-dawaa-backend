/**
 * Winston Logger — Production-grade structured logging
 * Logs: Console (dev) + daily rotating files (prod)
 */
import { createLogger, format, transports } from 'winston';
import path from 'path';
import fs from 'fs';

const LOG_DIR = process.env.LOG_DIR || path.join(__dirname, '../../logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

const { combine, timestamp, printf, colorize, errors, json } = format;

// Human-readable format for dev
const devFormat = combine(
  colorize(),
  timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  errors({ stack: true }),
  printf(({ level, message, timestamp, stack, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `${timestamp} [${level}]: ${stack || message}${metaStr}`;
  })
);

// JSON format for prod (structured, parseable by SIEM tools)
const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  json()
);

const isDev = process.env.NODE_ENV !== 'production';

export const logger = createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: isDev ? devFormat : prodFormat,
  defaultMeta: { service: 'al-dawaa-backend' },
  transports: [
    // Always log to console
    new transports.Console(),
    // Error log — persistent
    new transports.File({
      filename: path.join(LOG_DIR, 'error.log'),
      level: 'error',
      maxsize: 10 * 1024 * 1024, // 10MB
      maxFiles: 10,
    }),
    // Combined log — persistent
    new transports.File({
      filename: path.join(LOG_DIR, 'combined.log'),
      maxsize: 10 * 1024 * 1024,
      maxFiles: 30,
    }),
    // Security events — separate file for SIEM
    new transports.File({
      filename: path.join(LOG_DIR, 'security.log'),
      level: 'warn',
      maxsize: 10 * 1024 * 1024,
      maxFiles: 30,
    }),
  ],
});

/** Log a security event (login, failed auth, suspicious activity) */
export function securityLog(event: string, details: Record<string, unknown>): void {
  logger.warn({ event, ...details, securityEvent: true });
}

/** Log an audit event (data access, modifications) */
export function auditLog(userId: string, action: string, resource: string, detail: string, ip?: string): void {
  logger.info({ event: 'AUDIT', userId, action, resource, detail, ip, auditEvent: true });
}
