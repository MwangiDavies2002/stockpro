const router = require('express').Router();
const controller = require('../controllers/metaWorkerController');

router.get('/', controller.run);
router.post('/', controller.run);
module.exports = router;
