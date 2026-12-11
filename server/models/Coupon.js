const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  type: { type: String, enum: ['percent', 'fixed'], required: true },
  value: { type: Number, required: true, min: 0 },
  maxDiscount: { type: Number, min: 0 },
  usageLimit: { type: Number, min: 1 },
  usedCount: { type: Number, default: 0, min: 0 },
  validFrom: Date,
  validUntil: Date,
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

couponSchema.pre('validate', function () {
  if (this.type === 'percent' && this.value > 100) this.invalidate('value', 'Percentage discounts cannot exceed 100');
});

module.exports = mongoose.model('Coupon', couponSchema);
