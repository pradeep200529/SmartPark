const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const pricing = require('../controllers/pricingController');

router.use(protect);
router.get('/', pricing.getPricing);
router.put('/', authorize('admin'), pricing.updatePricing);
router.get('/coupons', authorize('admin'), pricing.listCoupons);
router.post('/coupons', authorize('admin'), pricing.createCoupon);
router.put('/coupons/:id', authorize('admin'), pricing.updateCoupon);
router.delete('/coupons/:id', authorize('admin'), pricing.deleteCoupon);

module.exports = router;
