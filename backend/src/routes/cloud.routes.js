const router = require('express').Router();
const { getStatus, saveConfig } = require('../controllers/cloud.controller');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/status', getStatus);
router.post('/config', authorize('admin'), saveConfig);

module.exports = router;
