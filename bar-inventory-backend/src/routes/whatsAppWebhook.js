const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const controller = require('../controllers/whatsAppWebhookController');

router.use(rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }));
router.get('/:businessId', controller.verify);
router.post('/:businessId', controller.receive);
module.exports = router;
