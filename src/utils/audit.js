const db   = require('../config/database');
const genId = require('./id');

/**
 * Log an action to the audit_logs table
 * @param {object} opts
 * @param {string} opts.userId
 * @param {string} opts.username
 * @param {string} opts.action     - e.g. 'LOGIN', 'UPLOAD', 'DELETE_RECORD'
 * @param {string} [opts.resource]  - e.g. 'records', 'users'
 * @param {string} [opts.resourceId]
 * @param {string} [opts.details]   - JSON string or plain text
 * @param {string} [opts.ip]
 */
function auditLog({ userId = '', username = '', action, resource = '', resourceId = '', details = '', ip = '' }) {
  try {
    const stmt = db.prepare(`
      INSERT INTO audit_logs (id, user_id, username, action, resource, resource_id, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(genId(), userId, username, action, resource, resourceId, details, ip);
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

module.exports = auditLog;
