const router = require('express').Router();
const ctrl   = require('../controllers/dataController');
const { authenticate, authorize } = require('../middleware/auth');

// Special route first (before /:projectId/*)
router.get('/medical-devices/kpis', authenticate, ctrl.medKpis);

router.get('/:projectId/records',            authenticate, ctrl.records);
router.get('/:projectId/kpis',               authenticate, ctrl.kpis);
router.get('/:projectId/charts/:chartType',  authenticate, ctrl.chart);
router.get('/:projectId/filter-options',     authenticate, ctrl.filterOptions);
router.get('/:projectId/rankings',           authenticate, ctrl.rankings);
router.get('/:projectId/charts/by-dimension',authenticate, ctrl.dimensionChart);
router.delete('/:projectId/records/:recordId', authenticate, authorize('admin','manager'), ctrl.deleteRecord);
router.put('/:projectId/records/:recordId',    authenticate, authorize('admin','manager'), ctrl.updateRecord);

module.exports = router;
