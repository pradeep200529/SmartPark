const Pricing = require('../models/Pricing');
const Coupon = require('../models/Coupon');
const Subscription = require('../models/Subscription');
const ParkingSlot = require('../models/ParkingSlot');

const RATE_DEFAULTS = {
  key: 'default',
  hourlyRates: { Bike: 10, Car: 20, SUV: 30, 'Electric Vehicle': 15, Truck: 40, Bus: 50, Auto: 15 },
  evChargingRatePerHour: 25,
  lateExitFeePerHour: 50,
  monthlyPassPrice: 3000
};

const getPricing = async () => {
  try {
    return await Pricing.findOneAndUpdate(
      { key: 'default' },
      { $setOnInsert: RATE_DEFAULTS },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code === 11000) return Pricing.findOne({ key: 'default' });
    throw error;
  }
};

const calculateQuote = async ({ slotId, vehicleType, bookingDate, startTime, endTime, evChargingHours = 0, couponCode, userId }) => {
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(bookingDate || '') &&
    Number.isFinite(Date.parse(`${bookingDate}T00:00:00Z`)) &&
    new Date(`${bookingDate}T00:00:00Z`).toISOString().slice(0, 10) === bookingDate;
  const validTime = (value) => /^\d{2}:\d{2}$/.test(value || '') &&
    Number(value.slice(0, 2)) <= 23 && Number(value.slice(3)) <= 59;
  if (!validDate || !validTime(startTime) || !validTime(endTime) ||
      startTime >= endTime) {
    throw Object.assign(new Error('Enter a valid booking date and time range'), { status: 400 });
  }
  const durationHours = Math.round(((Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3)) -
    Number(startTime.slice(0, 2)) * 60 - Number(startTime.slice(3))) / 60) * 100) / 100;
  const chargingHours = Number(evChargingHours) || 0;
  if (!Number.isFinite(chargingHours) || chargingHours < 0 || chargingHours > durationHours) {
    throw Object.assign(new Error('Charging hours must be between zero and the reservation duration'), { status: 400 });
  }
  if (!['Bike', 'Car', 'SUV', 'Electric Vehicle', 'Truck', 'Bus', 'Auto'].includes(vehicleType)) {
    throw Object.assign(new Error('Select a supported vehicle type'), { status: 400 });
  }

  const [slot, pricing] = await Promise.all([ParkingSlot.findById(slotId), getPricing()]);
  if (!slot) throw Object.assign(new Error('Parking slot not found'), { status: 404 });
  if (slot.status === 'maintenance') throw Object.assign(new Error('This slot is under maintenance'), { status: 409 });
  if (slot.status === 'occupied') throw Object.assign(new Error('This slot is currently occupied'), { status: 409 });
  if (slot.vehicleType !== 'Any' && slot.vehicleType !== vehicleType) {
    throw Object.assign(new Error('This slot does not support the selected vehicle type'), { status: 409 });
  }
  if (vehicleType === 'Electric Vehicle' && !slot.evChargingAvailable) {
    throw Object.assign(new Error('Select an EV charging slot for an electric vehicle'), { status: 409 });
  }
  if (chargingHours > 0 && (vehicleType !== 'Electric Vehicle' || !slot.evChargingAvailable)) {
    throw Object.assign(new Error('EV charging is only available in a compatible EV charging slot'), { status: 400 });
  }

  const pass = userId ? await Subscription.findOne({
    userId, status: 'active', startsOn: { $lte: bookingDate }, expiresOn: { $gte: bookingDate }
  }) : null;
  const hourlyRate = pricing.hourlyRates[vehicleType];
  const grossParkingFee = Math.round(durationHours * hourlyRate * 100) / 100;
  const monthlyPassDiscount = pass ? grossParkingFee : 0;
  const parkingFee = Math.max(0, grossParkingFee - monthlyPassDiscount);
  const chargingRate = pricing.evChargingRatePerHour;
  const chargingFee = Math.round(chargingHours * chargingRate * 100) / 100;

  let coupon;
  let discount = 0;
  if (couponCode?.trim()) {
    coupon = await Coupon.findOne({ code: couponCode.trim().toUpperCase(), isActive: true });
    const now = new Date();
    if (!coupon || (coupon.validFrom && coupon.validFrom > now) ||
        (coupon.validUntil && coupon.validUntil < now) ||
        (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit)) {
      throw Object.assign(new Error('This coupon is invalid, expired, or fully redeemed'), { status: 400 });
    }
    const eligibleAmount = parkingFee + chargingFee;
    discount = coupon.type === 'percent'
      ? eligibleAmount * coupon.value / 100
      : coupon.value;
    if (coupon.maxDiscount != null) discount = Math.min(discount, coupon.maxDiscount);
    discount = Math.round(Math.min(discount, eligibleAmount) * 100) / 100;
  }

  return {
    durationHours, hourlyRate, grossParkingFee, parkingFee, chargingHours, chargingRate,
    chargingFee, discount, additionalCharges: 0, lateFee: 0, monthlyPassDiscount,
    couponCode: coupon?.code || '', total: Math.max(0, Math.round((parkingFee + chargingFee - discount) * 100) / 100),
    hasMonthlyPass: Boolean(pass)
  };
};

module.exports = { RATE_DEFAULTS, getPricing, calculateQuote };
