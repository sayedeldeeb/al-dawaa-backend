const db = require('../config/database');
const audit = require('../utils/audit');

// ── Helpers ────────────────────────────────────────────────────
function buildWhereClause(filters = {}) {
  const conditions = [];
  const params     = [];

  if (filters.region)     { conditions.push('region = ?');     params.push(filters.region); }
  if (filters.district)   { conditions.push('district = ?');   params.push(filters.district); }
  if (filters.senior)     { conditions.push('senior = ?');     params.push(filters.senior); }
  if (filters.supervisor) { conditions.push('supervisor = ?'); params.push(filters.supervisor); }
  if (filters.status)     { conditions.push('status_field = ?'); params.push(filters.status); }
  if (filters.dateFrom)   { conditions.push('record_date >= ?'); params.push(filters.dateFrom); }
  if (filters.dateTo)     { conditions.push('record_date <= ?'); params.push(filters.dateTo); }
  if (filters.month)      { conditions.push('month_year = ?'); params.push(filters.month); }
  if (filters.search) {
    conditions.push('(supervisor LIKE ? OR senior LIKE ? OR pharmacy_code LIKE ? OR patient_id LIKE ? OR mobile LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term, term, term);
  }

  return {
    clause: conditions.length ? 'AND ' + conditions.join(' AND ') : '',
    params,
  };
}

// GET /api/data/:projectId/records
function records(req, res, next) {
  try {
    const { projectId } = req.params;
    const page     = parseInt(req.query.page)     || 1;
    const pageSize = parseInt(req.query.pageSize) || 50;
    const filters  = req.query.filters ? JSON.parse(req.query.filters) : {};

    const { clause, params } = buildWhereClause(filters);
    const offset = (page - 1) * pageSize;

    const total = db.prepare(`
      SELECT COUNT(*) as cnt FROM records WHERE project_id = ? ${clause}
    `).get(projectId, ...params)?.cnt || 0;

    const rows = db.prepare(`
      SELECT id, region, district, senior, supervisor, pharmacy_code, patient_id,
             mobile, ref_number, record_date, month_year,
             uploaded_count, dispensed_count, pending_count,
             net_value, dispensed_value, status_field, extra_data, created_at
      FROM records
      WHERE project_id = ? ${clause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(projectId, ...params, pageSize, offset);

    // Parse extra_data JSON
    const data = rows.map(r => ({
      ...r,
      extra_data: (() => { try { return JSON.parse(r.extra_data); } catch { return {}; } })(),
    }));

    res.json({ success: true, data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) { next(err); }
}

// GET /api/data/:projectId/kpis
function kpis(req, res, next) {
  try {
    const { projectId } = req.params;
    const filters = req.query.filters ? JSON.parse(req.query.filters) : {};
    const { clause, params } = buildWhereClause(filters);

    const kpi = db.prepare(`
      SELECT
        COALESCE(SUM(uploaded_count),0)  AS totalUploaded,
        COALESCE(SUM(dispensed_count),0) AS totalDispensed,
        COALESCE(SUM(pending_count),0)   AS pending,
        COALESCE(SUM(net_value),0)       AS netValue,
        COALESCE(SUM(dispensed_value),0) AS dispensedValue,
        COUNT(*) AS recordCount
      FROM records WHERE project_id = ? ${clause}
    `).get(projectId, ...params);

    const successRate = kpi.totalUploaded > 0
      ? Math.round((kpi.totalDispensed / kpi.totalUploaded) * 100) : 0;

    res.json({
      success: true,
      data: {
        uploaded:       kpi.totalUploaded,
        invoiced:       kpi.totalDispensed,
        pending:        kpi.pending,
        successRate,
        netValue:       kpi.netValue,
        dispensedValue: kpi.dispensedValue,
        totalUploaded:  kpi.totalUploaded,
        totalDispensed: kpi.totalDispensed,
        recordCount:    kpi.recordCount,
      },
    });
  } catch (err) { next(err); }
}

// GET /api/data/:projectId/charts/:chartType
function chart(req, res, next) {
  try {
    const { projectId, chartType } = req.params;
    const filters = req.query.filters ? JSON.parse(req.query.filters) : {};
    const { clause, params } = buildWhereClause(filters);

    if (chartType === 'trend' || chartType === 'monthly-trend') {
      const rows = db.prepare(`
        SELECT month_year AS month,
          COALESCE(SUM(dispensed_count),0) AS count,
          COALESCE(SUM(net_value),0)       AS value
        FROM records WHERE project_id = ? ${clause}
        GROUP BY month_year ORDER BY month_year ASC
      `).all(projectId, ...params);
      return res.json({ success: true, data: rows });
    }

    if (chartType === 'by-region') {
      const rows = db.prepare(`
        SELECT region,
          COALESCE(SUM(dispensed_count),0) AS count,
          COALESCE(SUM(net_value),0)       AS value
        FROM records WHERE project_id = ? AND region != '' ${clause}
        GROUP BY region ORDER BY value DESC
      `).all(projectId, ...params);
      return res.json({ success: true, data: rows });
    }

    if (chartType === 'by-senior') {
      const rows = db.prepare(`
        SELECT senior AS name,
          COALESCE(SUM(uploaded_count),0)  AS uploaded,
          COALESCE(SUM(dispensed_count),0) AS dispensed,
          COALESCE(SUM(net_value),0)       AS value
        FROM records WHERE project_id = ? AND senior != '' ${clause}
        GROUP BY senior ORDER BY value DESC LIMIT 10
      `).all(projectId, ...params);
      return res.json({ success: true, data: rows });
    }

    if (chartType === 'by-supervisor') {
      const rows = db.prepare(`
        SELECT supervisor AS name,
          COALESCE(SUM(uploaded_count),0)  AS uploaded,
          COALESCE(SUM(dispensed_count),0) AS dispensed,
          COALESCE(SUM(net_value),0)       AS value
        FROM records WHERE project_id = ? AND supervisor != '' ${clause}
        GROUP BY supervisor ORDER BY value DESC LIMIT 10
      `).all(projectId, ...params);
      return res.json({ success: true, data: rows });
    }

    if (chartType === 'uploaded-vs-dispensed') {
      const rows = db.prepare(`
        SELECT month_year AS month,
          COALESCE(SUM(uploaded_count),0)  AS uploaded,
          COALESCE(SUM(dispensed_count),0) AS dispensed
        FROM records WHERE project_id = ? ${clause}
        GROUP BY month_year ORDER BY month_year ASC
      `).all(projectId, ...params);
      return res.json({ success: true, data: rows });
    }

    res.json({ success: true, data: [] });
  } catch (err) { next(err); }
}

// GET /api/data/:projectId/filter-options
function filterOptions(req, res, next) {
  try {
    const { projectId } = req.params;

    const regions     = db.prepare(`SELECT DISTINCT region     FROM records WHERE project_id = ? AND region     != '' ORDER BY region`).all(projectId).map(r => r.region);
    const seniors     = db.prepare(`SELECT DISTINCT senior     FROM records WHERE project_id = ? AND senior     != '' ORDER BY senior`).all(projectId).map(r => r.senior);
    const supervisors = db.prepare(`SELECT DISTINCT supervisor FROM records WHERE project_id = ? AND supervisor != '' ORDER BY supervisor`).all(projectId).map(r => r.supervisor);
    const districts   = db.prepare(`SELECT DISTINCT district   FROM records WHERE project_id = ? AND district   != '' ORDER BY district`).all(projectId).map(r => r.district);
    const statuses    = db.prepare(`SELECT DISTINCT status_field FROM records WHERE project_id = ? AND status_field != '' ORDER BY status_field`).all(projectId).map(r => r.status_field);
    const months      = db.prepare(`SELECT DISTINCT month_year FROM records WHERE project_id = ? AND month_year != '' ORDER BY month_year`).all(projectId).map(r => r.month_year);

    res.json({ success: true, data: { region: regions, senior: seniors, supervisor: supervisors, district: districts, status: statuses, month: months } });
  } catch (err) { next(err); }
}

// GET /api/data/:projectId/rankings
function rankings(req, res, next) {
  try {
    const { projectId } = req.params;
    const groupBy = req.query.groupBy || 'region';
    const filters = req.query.filters ? JSON.parse(req.query.filters) : {};
    const { clause, params } = buildWhereClause(filters);

    const groupCol = ['region','senior','supervisor','district'].includes(groupBy) ? groupBy : 'region';

    const rows = db.prepare(`
      SELECT ${groupCol} AS name,
        COALESCE(SUM(uploaded_count),0)  AS tot_u,
        COALESCE(SUM(dispensed_count),0) AS tot_i,
        COALESCE(SUM(net_value),0)       AS tot_v
      FROM records WHERE project_id = ? AND ${groupCol} != '' ${clause}
      GROUP BY ${groupCol}
      ORDER BY tot_i DESC
    `).all(projectId, ...params);

    const withPct = rows.map(r => ({ ...r, pct: r.tot_u > 0 ? r.tot_i / r.tot_u : 0 }));
    const top5    = withPct.slice(0, 5);
    const bottom5 = [...withPct].sort((a, b) => a.tot_i - b.tot_i).slice(0, 5);

    res.json({ success: true, data: { all: withPct, top5, bottom5 } });
  } catch (err) { next(err); }
}

// GET /api/data/:projectId/charts/by-dimension
function dimensionChart(req, res, next) {
  try {
    const { projectId } = req.params;
    const dimension = req.query.dimension || 'region';
    const filters   = req.query.filters ? JSON.parse(req.query.filters) : {};
    const { clause, params } = buildWhereClause(filters);

    const col = ['region','senior','supervisor','district'].includes(dimension) ? dimension : 'region';

    const rows = db.prepare(`
      SELECT ${col} AS name,
        COALESCE(SUM(dispensed_count),0) AS count,
        COALESCE(SUM(net_value),0)       AS value
      FROM records WHERE project_id = ? AND ${col} != '' ${clause}
      GROUP BY ${col} ORDER BY value DESC LIMIT 20
    `).all(projectId, ...params);

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

// GET /api/data/medical-devices/kpis  (special endpoint)
function medKpis(req, res, next) {
  try {
    const filters = req.query.filters ? JSON.parse(req.query.filters) : {};
    const { clause, params } = buildWhereClause(filters);

    const kpi = db.prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status_field = 'out_for_delivery' THEN 1 ELSE 0 END),0) AS outForDeliveryCount,
        COALESCE(SUM(CASE WHEN status_field = 'delivered'         THEN 1 ELSE 0 END),0) AS deliveredCount,
        COALESCE(SUM(CASE WHEN status_field = 'out_for_delivery' THEN net_value ELSE 0 END),0) AS outForDeliveryValue,
        COALESCE(SUM(CASE WHEN status_field = 'delivered'         THEN net_value ELSE 0 END),0) AS deliveredValue
      FROM records WHERE project_id = 'medical-devices' ${clause}
    `).get(...params);

    res.json({ success: true, data: kpi });
  } catch (err) { next(err); }
}

// DELETE /api/data/:projectId/records/:recordId
function deleteRecord(req, res, next) {
  try {
    const { projectId, recordId } = req.params;
    const existing = db.prepare('SELECT id FROM records WHERE id = ? AND project_id = ?').get(recordId, projectId);
    if (!existing) return res.status(404).json({ success: false, message: 'Record not found' });

    db.prepare('DELETE FROM records WHERE id = ?').run(recordId);
    audit({ userId: req.user.id, username: req.user.username, action: 'DELETE_RECORD', resource: 'records', resourceId: recordId, ip: req.ip });

    res.json({ success: true, message: 'Record deleted' });
  } catch (err) { next(err); }
}

// PUT /api/data/:projectId/records/:recordId
function updateRecord(req, res, next) {
  try {
    const { projectId, recordId } = req.params;
    const existing = db.prepare('SELECT id FROM records WHERE id = ? AND project_id = ?').get(recordId, projectId);
    if (!existing) return res.status(404).json({ success: false, message: 'Record not found' });

    const { region, district, senior, supervisor, uploadedCount, dispensedCount, pendingCount, netValue, statusField, extraData } = req.body;

    db.prepare(`
      UPDATE records SET
        region          = COALESCE(?, region),
        district        = COALESCE(?, district),
        senior          = COALESCE(?, senior),
        supervisor      = COALESCE(?, supervisor),
        uploaded_count  = COALESCE(?, uploaded_count),
        dispensed_count = COALESCE(?, dispensed_count),
        pending_count   = COALESCE(?, pending_count),
        net_value       = COALESCE(?, net_value),
        status_field    = COALESCE(?, status_field),
        extra_data      = COALESCE(?, extra_data)
      WHERE id = ?
    `).run(region, district, senior, supervisor, uploadedCount, dispensedCount, pendingCount, netValue, statusField,
           extraData ? JSON.stringify(extraData) : null, recordId);

    audit({ userId: req.user.id, username: req.user.username, action: 'UPDATE_RECORD', resource: 'records', resourceId: recordId, ip: req.ip });

    const updated = db.prepare('SELECT * FROM records WHERE id = ?').get(recordId);
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
}

module.exports = { records, kpis, chart, filterOptions, rankings, dimensionChart, medKpis, deleteRecord, updateRecord };
