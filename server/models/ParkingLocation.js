const mongoose = require('mongoose');

const parkingLocationSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  address: { type: String, trim: true, default: '' },
  description: { type: String, trim: true, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('ParkingLocation', parkingLocationSchema);
