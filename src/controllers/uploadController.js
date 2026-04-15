const XLSX   = require('xlsx');
const db     = require('../config/database');
const genId  = require('../utils/id');
const audit  = require('../utils/audit');
const fs     = require('fs');
const path   = require('path');

// ── Column mapping helpers ─────────────────────────────────────
const STANDARD_FIELDS = [
  'region','district','senior','supervisor','pharmacy_code','patient_id',
  'mobile','ref_number','record_date','month_year',
  'uploaded_count','dispensed_count','pending_count','net_value','dispensed_value','status_field',
];

function mapRow(row, mapping) {
  const mapped = {};
  const extra  = {};

  for (const [excelCol, value] of Object.entries(row)) {
    const stdField = mapping?.[excelCol] || normalizeColName(excelCol);
    if (STANDARD_FIELDS.includes(stdField)) {
      mapped[stdField] = value;
    } else {
      extra[excelCol] = value;
    }
  }

  return { mapped, extra };
}

function normalizeColName(col) {
  return col.toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

// POST /api/upload/:projectId
async function upload(req, res, next) {
  let tempPath = null;
  try {
    const { projectId } = req.params;
    const mode          = req.body.mode || 'append'; // append | replace
    const columnMapping = req.body.columnMapping ? JSON.parse(req.body.columnMapping) : null;

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    tempPath = req.file.path;

    // Verify project exists
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
    if (!project) {
      fs.unlinkSync(tempPath);
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    // Parse Excel / CSV
    const workbook = XLSX.readFile(tempPath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rawRows   = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

    if (rawRows.length === 0) {
      fs.unlinkSync(tempPath);
      return res.status(400).json({ success: false, message: 'File is empty or has no data rows' });
    }

    // Create batch
    const batchId = genId();
    db.prepare(`
      INSERT INTO upload_batches (id, project_id, filename, record_count, mode, uploaded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(batchId, projectId, req.file.originalname, rawRows.length, mode, req.user.id);

    // If replace mode — soft-delete old records by removing batch association
    if (mode === 'replace') {
      db.prepare('DELETE FROM records WHERE project_id = ?').run(projectId);
    }

    // Insert records in transaction
    const insertRecord = db.prepare(`
      INSERT INTO records (
        id, project_id, batch_id,
        region, district, senior, supervisor, pharmacy_code, patient_id,
        mobile, ref_number, record_date, month_year,
        uploaded_count, dispensed_count, pending_count,
        net_value, dispensed_value, status_field, extra_data
      ) VALUES (
        ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?
      )
    `);

    const insertMany = db.transaction((rows) => {
      for (const row of rows) {
        const { mapped, extra } = mapRow(row, columnMapping);
        insertRecord.run(
          genId(), projectId, batchId,
          mapped.region        || '',
          mapped.district      || '',
          mapped.senior        || '',
          mapped.supervisor    || '',
          mapped.pharmacy_code || '',
          mapped.patient_id    || '',
          mapped.mobile        || '',
          mapped.ref_number    || '',
          mapped.record_date   || '',
          mapped.month_year    || '',
          parseNum(mapped.uploaded_count),
          parseNum(mapped.dispensed_count),
          parseNum(mapped.pending_count),
          parseNum(mapped.net_value),
          parseNum(mapped.dispensed_value),
          mapped.status_field  || '',
          JSON.stringify(extra)
        );
      }
    });

    insertMany(rawRows);

    // Update batch record count
    db.prepare('UPDATE upload_batches SET record_count = ? WHERE id = ?').run(rawRows.length, batchId);

    // Cleanup temp file
    fs.unlinkSync(tempPath);

    audit({
      userId: req.user.id, username: req.user.username,
      action: 'UPLOAD_FILE', resource: 'upload', resourceId: batchId,
      details: JSON.stringify({ projectId, filename: req.file.originalname, rows: rawRows.length, mode }),
      ip: req.ip,
    });

    res.status(201).json({
      success: true,
      data: {
        batchId,
        projectId,
        filename:    req.file.originalname,
        recordCount: rawRows.length,
        mode,
        columns:     Object.keys(rawRows[0] || {}),
      },
    });
  } catch (err) {
    if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    next(err);
  }
}

function parseNum(val) {
  const n = parseFloat(String(val).replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}

// GET /api/upload/:projectId/batches
function batches(req, res, next) {
  try {
    const { projectId } = req.params;
    const rows = db.prepare(`
      SELECT b.id, b.filename, b.record_count, b.mode, b.status, b.created_at,
             u.username AS uploaded_by_username, u.full_name AS uploaded_by_name
      FROM upload_batches b
      LEFT JOIN users u ON b.uploaded_by = u.id
      WHERE b.project_id = ?
      ORDER BY b.created_at DESC
    `).all(projectId);

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

// POST /api/upload/batches/:batchId/rollback
function rollback(req, res, next) {
  try {
    const { batchId } = req.params;
    const batch = db.prepare('SELECT * FROM upload_batches WHERE id = ?').get(batchId);
    if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });
    if (batch.status === 'rolled_back') return res.status(400).json({ success: false, message: 'Batch already rolled back' });

    // Delete all records in this batch
    const deleted = db.prepare('DELETE FROM records WHERE batch_id = ?').run(batchId).changes;
    db.prepare("UPDATE upload_batches SET status = 'rolled_back' WHERE id = ?").run(batchId);

    audit({ userId: req.user.id, username: req.user.username, action: 'ROLLBACK_BATCH', resource: 'upload', resourceId: batchId, details: JSON.stringify({ deletedRecords: deleted }), ip: req.ip });

    res.json({ success: true, message: `Batch rolled back. ${deleted} records removed.`, deletedRecords: deleted });
  } catch (err) { next(err); }
}

// DELETE /api/upload/batches/:batchId
function deleteBatch(req, res, next) {
  try {
    const { batchId } = req.params;
    const batch = db.prepare('SELECT id FROM upload_batches WHERE id = ?').get(batchId);
    if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });

    db.prepare('DELETE FROM records WHERE batch_id = ?').run(batchId);
    db.prepare('DELETE FROM upload_batches WHERE id = ?').run(batchId);

    audit({ userId: req.user.id, username: req.user.username, action: 'DELETE_BATCH', resource: 'upload', resourceId: batchId, ip: req.ip });

    res.json({ success: true, message: 'Batch and its records deleted permanently' });
  } catch (err) { next(err); }
}

module.exports = { upload, batches, rollback, deleteBatch };
