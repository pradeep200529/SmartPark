const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const expireReservations = require('../middleware/expireReservations');
const admin = require('../controllers/adminController');

router.use(protect, expireReservations, authorize('admin'));
router.get('/dashboard', admin.dashboard);
router.get('/users', admin.users);
router.put('/users/:id/status', admin.updateUserStatus);
router.get('/bookings', require('../controllers/bookingController').allBookings);
router.get('/reports', admin.reports);

module.exports = router;
