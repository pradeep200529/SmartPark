const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const expireReservations = require('../middleware/expireReservations');
const bookings = require('../controllers/bookingController');

router.use(protect, expireReservations);
router.post('/estimate', bookings.estimateBooking);
router.post('/verify-qr', authorize('admin'), bookings.verifyQr);
router.post('/', bookings.createBooking);
router.get('/active', bookings.activeBookingsForMap);
router.get('/my-bookings', bookings.myBookings);
router.get('/:id/qr', bookings.getBookingQr);
router.get('/:id', bookings.getBooking);
router.get('/', authorize('admin'), bookings.allBookings);
router.put('/:id/check-in', bookings.checkInBooking);
router.put('/:id/cancel', bookings.cancelBooking);
router.put('/:id/release', bookings.releaseBooking);

module.exports = router;
