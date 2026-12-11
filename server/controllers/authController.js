const { validationResult } = require('express-validator');
const User = require('../models/User');
const createToken = require('../utils/token');

const authResponse = (res, user) => res.json({
  token: createToken(user),
  user: { id: user._id, name: user.name, email: user.email, studentId: user.studentId, phone: user.phone, role: user.role }
});

exports.register = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
  try {
    const { name, email, studentId, phone, password } = req.body;
    if (await User.findOne({ email: email.toLowerCase() })) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }
    const user = await User.create({ name, email, studentId, phone, password, role: 'user' });
    authResponse(res, user);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.login = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email?.toLowerCase() }).select('+password');
  if (!user || !user.isActive || user.role !== 'user' || !(await user.comparePassword(password))) {
    return res.status(401).json({ message: 'Invalid email or password' });
  }
  authResponse(res, user);
};

exports.adminLogin = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email?.toLowerCase() }).select('+password');
  if (!user || !user.isActive || user.role !== 'admin' || !(await user.comparePassword(password))) {
    return res.status(401).json({ message: 'Invalid admin credentials' });
  }
  authResponse(res, user);
};

exports.profile = (req, res) => res.json({
  user: { id: req.user._id, name: req.user.name, email: req.user.email, studentId: req.user.studentId, phone: req.user.phone, role: req.user.role }
});

exports.updateProfile = async (req, res) => {
  const { name, studentId, phone, password } = req.body;
  if (name) req.user.name = name;
  if (studentId !== undefined) req.user.studentId = studentId;
  if (phone !== undefined) req.user.phone = phone;
  if (password) {
    if (password.length < 6) return res.status(400).json({ message: 'Password must be at least 6 characters' });
    req.user.password = password;
  }
  await req.user.save();
  exports.profile(req, res);
};
