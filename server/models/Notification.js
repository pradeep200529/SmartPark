const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
  type: { type: String, enum: ['booking', 'payment', 'cancellation', 'expiry', 'reminder', 'late_exit', 'subscription', 'announcement', 'system'], default: 'system' },
  title: { type: String, required: true },
  message: { type: String, required: true },
  readAt: Date
}, { timestamps: true });

notificationSchema.index({ userId:  1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
