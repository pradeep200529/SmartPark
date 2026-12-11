const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const expireReservations = require('../middleware/expireReservations');
const slots = require('../controllers/slotController');

router.use(protect, expireReservations);
router.get('/', slots.getSlots);
router.get('/availability', slots.getCampusAvailability);
router.get('/available', slots.getAvailableSlots);
router.get('/locations', slots.getLocations);
router.get('/:id/availability', slots.getAvailability);
router.post('/', authorize('admin'), slots.createSlot);
router.put('/:id', authorize('admin'), slots.updateSlot);
router.delete('/:id', authorize('admin'), slots.deleteSlot);

module.exports = router;
