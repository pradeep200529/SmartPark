const Notification = require('../models/Notification');
const mongoose = require('mongoose');
const Feedback = require('../models/Feedback');
const Vehicle = require('../models/Vehicle');
const notify = require('../utils/notifications');

exports.myNotifications = async (req, res) => res.json(await Notification.find({ userId: req.user._id })
  .populate('bookingId', 'bookingId bookingStatus')
  .sort({ createdAt: -1 }).limit(100));

exports.markNotificationRead = async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { $set: { readAt: new Date() } },
    { new: true }
  );
  if (!notification) return res.status(404).json({ message: 'Notification not found' });
  res.json(notification);
};

exports.markAllNotificationsRead = async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  res.json({ message: 'Notifications marked as read' });
};

exports.deleteNotification = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid notification ID' });
  const notification = await Notification.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!notification) return res.status(404).json({ message: 'Notification not found' });
  res.json({ message: 'Notification deleted' });
};

exports.myFeedback = async (req, res) => res.json(await Feedback.find({ userId: req.user._id }).sort({ createdAt: -1 }));

exports.createFeedback = async (req, res) => {
  const { message, category, rating } = req.body;
  if (!message?.trim()) return res.status(400).json({ message: 'Feedback message is required' });
  const feedback = await Feedback.create({ userId: req.user._id, message, category, rating });
  res.status(201).json(feedback);
};

exports.allFeedback = async (_req, res) => res.json(await Feedback.find()
  .populate('userId', 'name email')
  .populate('respondedBy', 'name')
  .sort({ createdAt: -1 }));

exports.respondFeedback = async (req, res) => {
  const response = req.body.response?.trim();
  if (!response) return res.status(400).json({ message: 'A response is required' });
  const feedback = await Feedback.findByIdAndUpdate(req.params.id, {
    $set: { response, respondedBy: req.user._id, status: 'responded' }
  }, { new: true, runValidators: true });
  if (!feedback) return res.status(404).json({ message: 'Feedback not found' });
  await notify(feedback.userId, 'system', 'Feedback response received', 'An administrator has responded to your feedback.');
  res.json(feedback);
};

exports.myVehicles = async (req, res) => res.json(await Vehicle.find({ userId: req.user._id }).sort({ createdAt: -1 }));
