const db    = require('../config/database');
const genId = require('../utils/id');
const audit = require('../utils/audit');

// GET /api/projects
function list(req, res, next) {
  try {
    const projects = db.prepare(`
      SELECT id, name_en, name_ar, icon, status, description, created_at
      FROM projects WHERE status != 'archived' ORDER BY name_en
    `).all();
    res.json({ success: true, data: projects });
  } catch (err) { next(err); }
}

// GET /api/projects/global-summary
function globalSummary(req, res, next) {
  try {
    const projects = db.prepare(`
      SELECT id, name_en, name_ar, icon, status FROM projects WHERE status = 'active'
    `).all();

    const projectsWithKpis = projects.map(p => {
      const kpi = db.prepare(`
        SELECT
          COALESCE(SUM(uploaded_count),0)  AS uploaded,
          COALESCE(SUM(dispensed_count),0) AS invoiced,
          COALESCE(SUM(pending_count),0)   AS pending,
          COALESCE(SUM(net_value),0)       AS netValue,
          COUNT(*) AS totalRecords
        FROM records WHERE project_id = ?
      `).get(p.id);

      const successRate = kpi.uploaded > 0
        ? Math.round((kpi.invoiced / kpi.uploaded) * 100) : 0;

      return { ...p, kpis: { ...kpi, successRate } };
    });

    res.json({ success: true, data: { projects: projectsWithKpis } });
  } catch (err) { next(err); }
}

// GET /api/projects/:id
function getOne(req, res, next) {
  try {
    const project = db.prepare(`
      SELECT id, name_en, name_ar, icon, status, description, created_at
      FROM projects WHERE id = ?
    `).get(req.params.id);

    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    res.json({ success: true, data: project });
  } catch (err) { next(err); }
}

// POST /api/projects
function create(req, res, next) {
  try {
    const { id, nameEn, nameAr, icon, status, description } = req.body;
    const projectId = id || genId();

    db.prepare(`
      INSERT INTO projects (id, name_en, name_ar, icon, status, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(projectId, nameEn, nameAr, icon || '📊', status || 'active', description || '');

    audit({ userId: req.user.id, username: req.user.username, action: 'CREATE_PROJECT', resource: 'projects', resourceId: projectId, ip: req.ip });

    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    res.status(201).json({ success: true, data: project });
  } catch (err) { next(err); }
}

// PUT /api/projects/:id
function update(req, res, next) {
  try {
    const { nameEn, nameAr, icon, status, description } = req.body;
    const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Project not found' });

    db.prepare(`
      UPDATE projects SET
        name_en = COALESCE(?, name_en),
        name_ar = COALESCE(?, name_ar),
        icon    = COALESCE(?, icon),
        status  = COALESCE(?, status),
        description = COALESCE(?, description),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(nameEn, nameAr, icon, status, description, req.params.id);

    audit({ userId: req.user.id, username: req.user.username, action: 'UPDATE_PROJECT', resource: 'projects', resourceId: req.params.id, ip: req.ip });

    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    res.json({ success: true, data: project });
  } catch (err) { next(err); }
}

// DELETE /api/projects/:id
function remove(req, res, next) {
  try {
    const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Project not found' });

    db.prepare("UPDATE projects SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    audit({ userId: req.user.id, username: req.user.username, action: 'ARCHIVE_PROJECT', resource: 'projects', resourceId: req.params.id, ip: req.ip });

    res.json({ success: true, message: 'Project archived successfully' });
  } catch (err) { next(err); }
}

module.exports = { list, globalSummary, getOne, create, update, remove };
