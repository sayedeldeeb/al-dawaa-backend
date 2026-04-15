const router = require('express').Router();
const { login, me, logout } = require('../controllers/authController');
const { authenticate }      = require('../middleware/auth');
const { validateBody, schemas } = require('../middleware/validate');

router.post('/login',  validateBody(schemas.login), login);
router.get('/me',      authenticate, me);
router.post('/logout', authenticate, logout);

module.exports = router;
