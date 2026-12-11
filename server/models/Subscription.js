const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  status: { type: String, enum: ['pending_payment', 'active', 'expired', 'cancelled'], default: 'pending_payment' },
  price: { type: Number, required: true, min: 0 },
  startsOn: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  expiresOn: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  paymentExpiresAt: Date
}, { timestamps: true });

subscriptionSchema.index({ userId: 1, status: 1, expiresAt: 1 });

module.exports = mongoose.model('Subscription', subscriptionSchema);
