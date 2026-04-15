const express   = require('express');
const cors      = require('cors');
const helmet    = require('helmet');
const morgan    = require('morgan');
const rateLimit = require('express-rate-limit');
const { errorHandler, notFound } = require('./middleware/errorHandler');

const app = express();

// ── Security headers ───────────────────────────────────────────
app.use(helmet());

// Trust Railway / Render reverse proxy so req.ip is correct
app.set('trust proxy', 1);

// ── CORS ───────────────────────────────────────────────────────
// Build the allowed-origins list from the environment variable.
// FRONTEND_URL can be a single URL or a comma-separated list.
//   e.g.  FRONTEND_URL=https://al-dawaa.netlify.app
//   or    FRONTEND_URL=https://al-dawaa.netlify.app,https://www.al-dawaa.com
function buildAllowedOrigins() {
  const raw = process.env.FRONTEND_URL || '';
  const list = raw
    .split(',')
    .map(u => u.trim().replace(/\/$/, ''))   // remove trailing slash
    .filter(Boolean);

  // Always allow localhost in development
  if (process.env.NODE_ENV !== 'production') {
    list.push('http://localhost:3000', 'http://localhost:5173', 'http://localhost:4173');
  }

  return list;
}

const allowedOrigins = buildAllowedOrigins();
console.log('🔒 CORS allowed origins:', allowedOrigins);

app.use(cors({
  origin(origin, callback) {
    // Allow server-to-server requests (no Origin header: mobile apps, curl, etc.)
    if (!origin) return callback(null, true);

    const ok = allowedOrigins.some(o => {
      // Exact match or prefix match for subdomains
      return origin === o || origin.startsWith(o);
    });

    if (ok) return callback(null, true);
    console.warn(`CORS blocked: ${origin}`);
    callback(new Error(`CORS policy does not allow origin: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Handle pre-flight requests globally
app.options('*', cors());

// ── Rate limiting ──────────────────────────────────────────────
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests — try again later.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { success: false, message: 'Too many login attempts — try again in 15 minutes.' },
});

app.use('/api/', generalLimiter);
app.use('/api/auth/login', loginLimiter);

// ── Body parsing ───────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── Logging ────────────────────────────────────────────────────
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ── Health check ───────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    success:     true,
    status:      'healthy',
    timestamp:   new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    version:     process.env.npm_package_version || '1.0.0',
  });
});

// ── Routes ─────────────────────────────────────────────────────
app.use('/api/auth',     require('./routes/auth'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/data',     require('./routes/data'));
app.use('/api/upload',   require('./routes/upload'));
app.use('/api/admin',    require('./routes/admin'));

// ── Error handlers ─────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

module.exports = app;
