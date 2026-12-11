const mongoose = require('mongoose');
const crypto = require('crypto');

const bookingSchema = new mongoose.Schema({
  bookingId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  parkingSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSlot', required: true, index: true },
  bookingDate: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  vehicleType: { type: String, enum: ['Bike', 'Car', 'SUV', 'Electric Vehicle', 'Truck', 'Bus', 'Auto'], default: 'Car' },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle' },
  vehicleNumber: { type: String, required: true, trim: true, uppercase: true },
  evChargingHours: { type: Number, min: 0, default: 0 },
  priceBreakdown: {
    durationHours: { type: Number, default: 0 },
    hourlyRate: { type: Number, default: 0 },
    parkingFee: { type: Number, default: 0 },
    chargingHours: { type: Number, default: 0 },
    chargingRate: { type: Number, default: 0 },
    chargingFee: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    additionalCharges: { type: Number, default: 0 },
    lateFee: { type: Number, default: 0 },
    monthlyPassDiscount: { type: Number, default: 0 },
    couponCode: { type: String, default: '' },
    total: { type: Number, default: 0 }
  },
  paymentStatus: { type: String, enum: ['unpaid', 'paid', 'partially_paid', 'refunded'], default: 'unpaid' },
  paymentDueAmount: { type: Number, min: 0, default: 0 },
  paymentExpiresAt: Date,
  bookingStatus: { type: String, enum: ['pending_payment', 'reserved', 'occupied', 'completed', 'cancelled', 'expired'], default: 'pending_payment' },
  qrToken: { type: String, default: () => crypto.randomBytes(32).toString('hex'), select: false },
  actualEntryTime: Date,
  actualExitTime: Date
}, { timestamps: true });

bookingSchema.index({ parkingSlotId: 1, bookingDate: 1, bookingStatus: 1 });
bookingSchema.index({ bookingStatus: 1, bookingDate: 1, endTime: 1 });
bookingSchema.index({ userId: 1, bookingStatus: 1, bookingDate: 1 });

module.exports = mongoose.model('Booking', bookingSchema);
