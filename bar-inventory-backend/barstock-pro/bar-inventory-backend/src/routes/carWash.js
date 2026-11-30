const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/carWashController');

router.use(authenticate);

// Services
router.get('/services', controller.getServices);
router.post('/services', controller.saveService);
router.put('/services/:id', controller.saveService);

// Queue & Orders
router.get('/queue', controller.getQueue);
router.post('/check-in', controller.checkIn);
router.put('/orders/:id/status', controller.updateStatus);
router.post('/orders/:id/pay', controller.processPayment);
router.post('/orders/:id/inspection', controller.saveInspection);
router.get('/orders/:id/inspection', controller.getInspection);
router.get('/performance', controller.getStaffPerformance);

module.exports = router;
