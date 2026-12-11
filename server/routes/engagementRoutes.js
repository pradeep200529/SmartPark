const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const engagement = require('../controllers/engagementController');

router.use(protect);
router.get('/notifications', engagement.myNotifications);
router.put('/notifications/read-all', engagement.markAllNotificationsRead);
router.put('/notifications/:id/read', engagement.markNotificationRead);
router.delete('/notifications/:id', engagement.deleteNotification);
router.get('/feedback/mine', engagement.myFeedback);
router.post('/feedback', engagement.createFeedback);
router.get('/feedback', authorize('admin'), engagement.allFeedback);
router.put('/feedback/:id/respond', authorize('admin'), engagement.respondFeedback);
router.get('/vehicles', engagement.myVehicles);

module.exports = router;
