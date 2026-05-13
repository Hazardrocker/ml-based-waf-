const router = require('express').Router();
const c = require('../controllers/incidents.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/stats', c.getStats);
router.get('/', c.getAll);
router.get('/:id', c.getById);
router.post('/', c.create);
router.patch('/:id', c.update);
router.post('/:id/events', c.addEvent);

module.exports = router;
