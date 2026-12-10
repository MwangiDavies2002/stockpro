const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/integrationsController');

router.use(authenticate);
router.get('/meta/config', controller.getMetaConfig);
router.put('/meta/config', controller.saveMetaConfig);
router.post('/meta/verify-token', controller.generateVerifyToken);
router.post('/meta/test', controller.testMetaConfig);
router.post('/meta/subscribe', controller.subscribeMetaPage);
router.get('/meta/events', controller.getMetaEvents);
router.get('/whatsapp/config', controller.getWhatsAppConfig);
router.put('/whatsapp/config', controller.saveWhatsAppConfig);
router.post('/whatsapp/digest-test', controller.sendTestDigest);
router.get('/whatsapp/events', controller.getWhatsAppEvents);
module.exports = router;
