const router = require('express').Router();
const c = require('../controllers/alerts.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/', c.getAll);
router.post('/', c.create);
router.patch('/:id/acknowledge', c.acknowledge);
router.patch('/:id/resolve', c.resolve);

module.exports = router;
