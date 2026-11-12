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
module.exports = router;
