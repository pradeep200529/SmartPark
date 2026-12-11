const router = require('express').Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const auth = require('../controllers/authController');

router.post('/register', [
  body('name').trim().notEmpty().withMessage('Full name is required'),
  body('email').isEmail().withMessage('Enter a valid email'),
  body('studentId').optional().trim(),
  body('phone').optional().trim(),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
], auth.register);
router.post('/login', auth.login);
router.post('/admin-login', auth.adminLogin);
router.get('/profile', protect, auth.profile);
router.put('/profile', protect, auth.updateProfile);

module.exports = router;
