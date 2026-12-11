const mongoose = require('mongoose');

const pricingSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true },
  hourlyRates: {
    Bike: { type: Number, default: 10, min: 0 },
    Car: { type: Number, default: 20, min: 0 },
    SUV: { type: Number, default: 30, min: 0 },
    'Electric Vehicle': { type: Number, default: 15, min: 0 },
    Truck: { type: Number, default: 40, min: 0 },
    Bus: { type: Number, default: 50, min: 0 },
    Auto: { type: Number, default: 15, min: 0 }
  },
  evChargingRatePerHour: { type: Number, default: 25, min: 0 },
  lateExitFeePerHour: { type: Number, default: 50, min: 0 },
  monthlyPassPrice: { type: Number, default: 3000, min: 0 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

module.exports = mongoose.model('Pricing', pricingSchema);
