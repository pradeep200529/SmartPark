const mongoose = require('mongoose');

const reservationLockSchema = new mongoose.Schema({
  parkingSlotId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSlot', required: true },
  bookingDate: { type: String, required: true },
  lockId: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true }
}, { timestamps: true });

reservationLockSchema.index({ parkingSlotId: 1, bookingDate: 1 }, { unique: true });

module.exports = mongoose.model('ReservationLock', reservationLockSchema);
