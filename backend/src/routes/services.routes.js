const router = require('express').Router();
const c = require('../controllers/services.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/health', c.getHealth);
router.get('/', c.getAll);
router.get('/:id', c.getById);
router.patch('/:id/status', c.updateStatus);

module.exports = router;
