const Subscription = require('../models/Subscription');
const { getPricing } = require('../utils/pricing');
const campusDateTime = require('../utils/campusTime');
const addMonth = require('../utils/addMonth');

exports.listMine = async (req, res) => {
  const { date } = campusDateTime();
  await Subscription.updateMany(
    { userId: req.user._id, status: 'pending_payment', paymentExpiresAt: { $lte: new Date() } },
    { $set: { status: 'expired' } }
  );
  await Subscription.updateMany(
    { userId: req.user._id, status: 'active', expiresOn: { $lt: date } },
    { $set: { status: 'expired' } }
  );
  res.json(await Subscription.find({ userId: req.user._id }).sort({ createdAt: -1 }));
};

exports.purchase = async (req, res) => {
  const { date } = campusDateTime();
  const active = await Subscription.exists({
    userId: req.user._id, status: 'active', startsOn: { $lte: date }, expiresOn: { $gte: date }
  });
  if (active) return res.status(409).json({ message: 'You already have an active monthly pass' });
  const pricing = await getPricing();
  const free = pricing.monthlyPassPrice === 0;
  const expiresOn = addMonth(date);
  const subscription = await Subscription.create({
    userId: req.user._id,
    price: pricing.monthlyPassPrice,
    status: free ? 'active' : 'pending_payment',
    ...(free ? { startsOn: date, expiresOn } : {}),
    paymentExpiresAt: new Date(Date.now() + 10 * 60 * 1000)
  });
  res.status(201).json(subscription);
};
