require('dotenv').config();

const app = require('./src/app');
const db  = require('./src/config/database');

// ─────────────────────────────────────────────────────────────
//  AUTO-SEED: runs once on fresh database (no users exist yet)
// ─────────────────────────────────────────────────────────────
try {
  const userCount = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
  if (userCount === 0) {
    console.log('🌱 Fresh database detected — running initial seed...');
    require('./src/utils/seed');
  } else {
    console.log(`ℹ️  Database ready (${userCount} user(s) found, skipping seed)`);
  }
} catch (seedErr) {
  console.error('⚠️  Seed error (non-fatal):', seedErr.message);
}

// ─────────────────────────────────────────────────────────────
//  START SERVER
// ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀  AL-Dawaa Backend  →  port ${PORT}`);
  console.log(`📊  Environment : ${process.env.NODE_ENV || 'development'}`);
  console.log(`🗄️   Database    : ${process.env.DB_PATH || './data/aldawaa.db'}`);
  console.log(`🌐  CORS origin  : ${process.env.FRONTEND_URL || '(not set)'}`);
  console.log(`✅  Ready\n`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received — shutting down gracefully...');
  db.close();
  process.exit(0);
});

process.on('SIGINT', () => {
  db.close();
  process.exit(0);
});
