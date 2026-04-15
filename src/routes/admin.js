const router = require('express').Router();
const ctrl   = require('../controllers/adminController');
const { authenticate, authorize } = require('../middleware/auth');
const { validateBody, schemas }   = require('../middleware/validate');

// Users (admin only)
router.get('/users',     authenticate, authorize('admin'), ctrl.listUsers);
router.post('/users',    authenticate, authorize('admin'), validateBody(schemas.createUser), ctrl.createUser);
router.put('/users/:id', authenticate, authorize('admin'), validateBody(schemas.updateUser), ctrl.updateUser);
router.delete('/users/:id', authenticate, authorize('admin'), ctrl.deactivateUser);

// Audit logs (admin only)
router.get('/audit-logs', authenticate, authorize('admin'), ctrl.auditLogs);

// Notes (admin + manager)
router.get('/notes/:projectId',  authenticate, authorize('admin','manager'), ctrl.getNotes);
router.post('/notes/:projectId', authenticate, authorize('admin','manager'), validateBody(schemas.addNote), ctrl.addNote);

module.exports = router;
