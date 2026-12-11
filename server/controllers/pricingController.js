const Pricing = require('../models/Pricing');
const Coupon = require('../models/Coupon');
const { getPricing } = require('../utils/pricing');

exports.getPricing = async (_req, res) => res.json(await getPricing());

exports.updatePricing = async (req, res) => {
  const { hourlyRates, evChargingRatePerHour, lateExitFeePerHour, monthlyPassPrice } = req.body;
  const rates = ['Bike', 'Car', 'SUV', 'Electric Vehicle', 'Truck', 'Bus', 'Auto'];
  if (!hourlyRates || rates.some((type) => !Number.isFinite(Number(hourlyRates[type])) || Number(hourlyRates[type]) < 0) ||
      [evChargingRatePerHour, lateExitFeePerHour, monthlyPassPrice].some((value) => !Number.isFinite(Number(value)) || Number(value) < 0)) {
    return res.status(400).json({ message: 'Enter valid non-negative rates for all vehicle and service prices' });
  }
  const pricing = await Pricing.findOneAndUpdate(
    { key: 'default' },
    { $set: { hourlyRates, evChargingRatePerHour, lateExitFeePerHour, monthlyPassPrice, updatedBy: req.user._id } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  res.json(pricing);
};

exports.listCoupons = async (_req, res) => res.json(await Coupon.find().sort({ createdAt: -1 }));

exports.createCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.create({
      code: req.body.code,
      type: req.body.type,
      value: req.body.value,
      maxDiscount: req.body.maxDiscount || undefined,
      usageLimit: req.body.usageLimit || undefined,
      validFrom: req.body.validFrom ? new Date(`${req.body.validFrom}T00:00:00.000Z`) : undefined,
      validUntil: req.body.validUntil ? new Date(`${req.body.validUntil}T23:59:59.999Z`) : undefined,
      isActive: req.body.isActive !== false
    });
    res.status(201).json(coupon);
  } catch (error) {
    res.status(error.code === 11000 ? 409 : 400).json({ message: error.code === 11000 ? 'Coupon code already exists' : error.message });
  }
};

exports.updateCoupon = async (req, res) => {
  const current = await Coupon.findById(req.params.id);
  if (!current) return res.status(404).json({ message: 'Coupon not found' });
  const updates = {};
  for (const field of ['code', 'type', 'value', 'maxDiscount', 'usageLimit', 'isActive']) {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  }
  if ((updates.type || current.type) === 'percent' && Number(updates.value ?? current.value) > 100) {
    return res.status(400).json({ message: 'Percentage discounts cannot exceed 100' });
  }
  if (req.body.validFrom !== undefined) updates.validFrom = req.body.validFrom ? new Date(`${req.body.validFrom}T00:00:00.000Z`) : null;
  if (req.body.validUntil !== undefined) updates.validUntil = req.body.validUntil ? new Date(`${req.body.validUntil}T23:59:59.999Z`) : null;
  try {
    const coupon = await Coupon.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true, runValidators: true });
    res.json(coupon);
  } catch (error) {
    res.status(error.code === 11000 ? 409 : 400).json({ message: error.code === 11000 ? 'Coupon code already exists' : error.message });
  }
};

exports.deleteCoupon = async (req, res) => {
  const coupon = await Coupon.findByIdAndDelete(req.params.id);
  if (!coupon) return res.status(404).json({ message: 'Coupon not found' });
  res.json({ message: 'Coupon deleted' });
};

