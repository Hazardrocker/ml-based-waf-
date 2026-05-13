const router = require('express').Router();
const c = require('../controllers/resilience.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/score', c.getScore);
router.get('/history', c.getHistory);

module.exports = router;
