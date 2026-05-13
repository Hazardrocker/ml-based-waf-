const router = require('express').Router();
const c = require('../controllers/metrics.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/', c.getMetrics);
router.get('/latest', c.getLatest);
router.post('/ingest', c.ingest);

module.exports = router;
