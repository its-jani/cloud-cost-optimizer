// Aggregated router mount. Keeps server.js free of domain logic.
const { Router } = require('express');

const router = Router();

router.use('/auth', require('./auth'));
router.use('/scan', require('./scan'));
router.use('/resources', require('./resources'));
router.use('/recommendations', require('./recommendations'));
router.use('/summary', require('./summary'));
router.use('/export', require('./export'));

module.exports = router;
