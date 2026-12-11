const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const payments = require('../controllers/paymentController');

router.use(protect);
router.get('/mine', payments.myPayments);
router.get('/bookings/:id', payments.bookingPayments);
router.post('/verify', payments.verifyPayment);
router.post('/failed', payments.markFailed);
router.post('/bookings/:id/order', payments.createBookingOrder);
router.post('/subscriptions/:id/order', payments.createSubscriptionOrder);
router.get('/', authorize('admin'), payments.allPayments);

module.exports = router;
