const router = require('express').Router();
const ctrl   = require('../controllers/projectsController');
const { authenticate, authorize } = require('../middleware/auth');

router.get('/',               authenticate, ctrl.list);
router.get('/global-summary', authenticate, ctrl.globalSummary);
router.get('/:id',            authenticate, ctrl.getOne);
router.post('/',              authenticate, authorize('admin'), ctrl.create);
router.put('/:id',            authenticate, authorize('admin','manager'), ctrl.update);
router.delete('/:id',         authenticate, authorize('admin'), ctrl.remove);

module.exports = router;
