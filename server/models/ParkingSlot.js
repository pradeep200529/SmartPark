const mongoose = require('mongoose');

const slotSchema = new mongoose.Schema({
  slotNumber: { type: String, required: true, unique: true, trim: true },
  vehicleType: { type: String, enum: ['Car', 'Bike', 'SUV', 'Electric Vehicle', 'Truck', 'Bus', 'Auto', 'Any'], default: 'Any' },
  location: { type: String, required: true, trim: true },
  zone: { type: String, enum: ['North Zone', 'South Zone', 'East Zone', 'West Zone'], default: null },
  evChargingAvailable: { type: Boolean, default: false },
  status: { type: String, enum: ['available', 'occupied', 'reserved', 'maintenance'], default: 'available' }
}, { timestamps: true });

slotSchema.index({ status: 1 });

module.exports = mongoose.model('ParkingSlot', slotSchema);
