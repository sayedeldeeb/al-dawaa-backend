const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './data/aldawaa.db';

// Ensure data directory exists
const dbDir = path.dirname(path.resolve(DB_PATH));
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(path.resolve(DB_PATH));

// Enable WAL mode for better concurrency
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ════════════════════════════════════════════════
// SCHEMA
// ════════════════════════════════════════════════
db.exec(`
  -- Users
  CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    username    TEXT UNIQUE NOT NULL COLLATE NOCASE,
    password    TEXT NOT NULL,
    full_name   TEXT DEFAULT '',
    full_name_ar TEXT DEFAULT '',
    role        TEXT DEFAULT 'viewer' CHECK(role IN ('admin','manager','viewer')),
    is_active   INTEGER DEFAULT 1,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now'))
  );

  -- Projects
  CREATE TABLE IF NOT EXISTS projects (
    id          TEXT PRIMARY KEY,
    name_en     TEXT NOT NULL,
    name_ar     TEXT NOT NULL,
    icon        TEXT DEFAULT '📊',
    status      TEXT DEFAULT 'active' CHECK(status IN ('active','inactive','archived')),
    description TEXT DEFAULT '',
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now'))
  );

  -- Upload Batches
  CREATE TABLE IF NOT EXISTS upload_batches (
    id           TEXT PRIMARY KEY,
    project_id   TEXT NOT NULL,
    filename     TEXT NOT NULL,
    record_count INTEGER DEFAULT 0,
    mode         TEXT DEFAULT 'append' CHECK(mode IN ('append','replace')),
    uploaded_by  TEXT,
    status       TEXT DEFAULT 'active' CHECK(status IN ('active','rolled_back')),
    created_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (project_id)  REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by) REFERENCES users(id)
  );

  -- Records (flexible schema via JSON + indexed common fields)
  CREATE TABLE IF NOT EXISTS records (
    id               TEXT PRIMARY KEY,
    project_id       TEXT NOT NULL,
    batch_id         TEXT,
    region           TEXT DEFAULT '',
    district         TEXT DEFAULT '',
    senior           TEXT DEFAULT '',
    supervisor       TEXT DEFAULT '',
    pharmacy_code    TEXT DEFAULT '',
    patient_id       TEXT DEFAULT '',
    mobile           TEXT DEFAULT '',
    ref_number       TEXT DEFAULT '',
    record_date      TEXT DEFAULT '',
    month_year       TEXT DEFAULT '',
    uploaded_count   INTEGER DEFAULT 0,
    dispensed_count  INTEGER DEFAULT 0,
    pending_count    INTEGER DEFAULT 0,
    net_value        REAL DEFAULT 0,
    dispensed_value  REAL DEFAULT 0,
    status_field     TEXT DEFAULT '',
    extra_data       TEXT DEFAULT '{}',
    created_at       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (batch_id)   REFERENCES upload_batches(id) ON DELETE SET NULL
  );

  -- Indexes for common queries
  CREATE INDEX IF NOT EXISTS idx_records_project    ON records(project_id);
  CREATE INDEX IF NOT EXISTS idx_records_batch      ON records(batch_id);
  CREATE INDEX IF NOT EXISTS idx_records_region     ON records(project_id, region);
  CREATE INDEX IF NOT EXISTS idx_records_month      ON records(project_id, month_year);
  CREATE INDEX IF NOT EXISTS idx_records_senior     ON records(project_id, senior);
  CREATE INDEX IF NOT EXISTS idx_records_supervisor ON records(project_id, supervisor);

  -- Notes
  CREATE TABLE IF NOT EXISTS notes (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL,
    content     TEXT NOT NULL,
    author_name TEXT DEFAULT '',
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  -- Audit Logs
  CREATE TABLE IF NOT EXISTS audit_logs (
    id          TEXT PRIMARY KEY,
    user_id     TEXT DEFAULT '',
    username    TEXT DEFAULT '',
    action      TEXT NOT NULL,
    resource    TEXT DEFAULT '',
    resource_id TEXT DEFAULT '',
    details     TEXT DEFAULT '',
    ip_address  TEXT DEFAULT '',
    created_at  TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_audit_user    ON audit_logs(user_id);
  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
`);

module.exports = db;
