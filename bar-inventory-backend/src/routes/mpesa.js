const router = require('express').Router();
const ctrl   = require('../controllers/mpesaController');
const config = require('../controllers/mpesaConfigController');
const { authenticate,adminOnly } = require('../middleware/auth');

// Callback from Safaricom — no auth (public endpoint)
router.post('/callback', ctrl.callback);

// Protected routes
router.use(authenticate);
router.get('/config',config.getConfig);
router.put('/config',config.saveConfig);
router.delete('/config',config.deleteConfig);
router.post('/stk-push', ctrl.stkPush);
router.post('/test', adminOnly, ctrl.testConnection);
router.get('/logs', ctrl.getLogs);
router.get('/payments',  ctrl.getPayments);
router.get('/groups',    ctrl.getGroups);
router.get('/status/:id',ctrl.getStatus);
router.post('/payments/:id/recover',adminOnly,ctrl.recover);

module.exports = router;
