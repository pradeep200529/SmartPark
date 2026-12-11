const mongoose = require('mongoose');

const vehicleSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  registrationNumber: { type: String, required: true, uppercase: true, trim: true },
  vehicleType: { type: String, enum: ['Bike', 'Car', 'SUV', 'Electric Vehicle', 'Truck', 'Bus', 'Auto'], required: true }
}, { timestamps: true });

vehicleSchema.index({ userId: 1, registrationNumber: 1 }, { unique: true });

module.exports = mongoose.model('Vehicle', vehicleSchema);
