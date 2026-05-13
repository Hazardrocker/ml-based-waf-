const router = require('express').Router();
const c = require('../controllers/ai.controller');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.post('/chat', c.chat);
router.get('/history', c.getHistory);

module.exports = router;
