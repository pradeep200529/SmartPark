const router = require('express').Router();
const { protect } = require('../middleware/auth');
const subscriptions = require('../controllers/subscriptionController');

router.use(protect);
router.get('/mine', subscriptions.listMine);
router.post('/', subscriptions.purchase);

module.exports = router;
