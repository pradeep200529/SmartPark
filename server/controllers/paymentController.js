const crypto = require('crypto');
const Razorpay = require('razorpay');
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const Subscription = require('../models/Subscription');
const Coupon = require('../models/Coupon');
const ParkingSlot = require('../models/ParkingSlot');
const notify = require('../utils/notifications');
const campusDateTime = require('../utils/campusTime');
const addMonth = require('../utils/addMonth');

const isConfigured = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const gateway = () => {
  if (!isConfigured()) throw Object.assign(new Error('Razorpay is not configured. Add test API keys to server/.env.'), { status: 503 });
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
};
const sameText = (a, b) => {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

exports.createBookingOrder = async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  if (booking.userId.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You cannot pay for this booking' });
  if (!['pending_payment', 'completed'].includes(booking.bookingStatus) || booking.paymentDueAmount <= 0) {
    return res.status(409).json({ message: 'This booking has no payment due' });
  }
  if (booking.bookingStatus === 'pending_payment' && booking.paymentExpiresAt <= new Date()) {
    return res.status(409).json({ message: 'This reservation payment window has expired. Please book again.' });
  }
  if (!isConfigured()) return res.status(503).json({ message: 'Razorpay is not configured. Add test API keys to server/.env.' });
  try {
    const amount = Math.round(booking.paymentDueAmount * 100);
    const existing = await Payment.findOne({
      bookingId: booking._id, amount, status: 'created', createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) }
    });
    const clientOrder = existing ? { id: existing.razorpayOrderId, amount, currency: existing.currency } :
      await gateway().orders.create({ amount, currency: 'INR', receipt: `${booking.bookingId}-${Date.now()}` });
    if (!existing) await Payment.create({
      userId: req.user._id, bookingId: booking._id, razorpayOrderId: clientOrder.id, amount, currency: 'INR'
    });
    res.json({
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: clientOrder.id,
      amount: clientOrder.amount,
      currency: clientOrder.currency,
      name: 'SmartPark',
      description: `Parking reservation ${booking.bookingId}`,
      prefill: { name: req.user.name, email: req.user.email, contact: req.user.phone || '' }
    });
  } catch (error) {
    res.status(error.status || 502).json({ message: error.status ? error.message : 'Unable to create a Razorpay order' });
  }
};

exports.createSubscriptionOrder = async (req, res) => {
  const subscription = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
  if (!subscription) return res.status(404).json({ message: 'Monthly pass not found' });
  if (subscription.status !== 'pending_payment' || subscription.paymentExpiresAt <= new Date()) {
    return res.status(409).json({ message: 'This monthly pass is no longer awaiting payment' });
  }
  if (!isConfigured()) return res.status(503).json({ message: 'Razorpay is not configured. Add test API keys to server/.env.' });
  try {
    const amount = Math.round(subscription.price * 100);
    const existing = await Payment.findOne({
      subscriptionId: subscription._id, amount, status: 'created', createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) }
    });
    const order = existing ? { id: existing.razorpayOrderId, amount, currency: existing.currency } :
      await gateway().orders.create({ amount, currency: 'INR', receipt: `PASS-${subscription._id}-${Date.now()}` });
    if (!existing) await Payment.create({
      userId: req.user._id, subscriptionId: subscription._id, razorpayOrderId: order.id, amount, currency: 'INR'
    });
    res.json({
      keyId: process.env.RAZORPAY_KEY_ID, orderId: order.id, amount: order.amount, currency: order.currency,
      name: 'SmartPark', description: 'One-month campus parking pass',
      prefill: { name: req.user.name, email: req.user.email, contact: req.user.phone || '' }
    });
  } catch (error) {
    res.status(error.status || 502).json({ message: error.status ? error.message : 'Unable to create a Razorpay order' });
  }
};

exports.verifyPayment = async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  if (!orderId || !paymentId || !signature) return res.status(400).json({ message: 'Razorpay payment details are required' });
  const record = await Payment.findOne({ razorpayOrderId: orderId, userId: req.user._id });
  if (!record) return res.status(404).json({ message: 'Payment order not found' });
  if (record.status === 'captured') return res.json({ message: 'Payment already verified', payment: record });

  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
    .update(`${orderId}|${paymentId}`).digest('hex');
  if (!isConfigured() || !sameText(expected, signature)) {
    return res.status(400).json({ message: 'Payment signature verification failed' });
  }

  try {
    const razorpay = gateway();
    let remotePayment = await razorpay.payments.fetch(paymentId);
    if (remotePayment.order_id !== orderId || remotePayment.amount !== record.amount || remotePayment.currency !== record.currency) {
      return res.status(400).json({ message: 'Payment does not match the order amount' });
    }
    if (remotePayment.status === 'authorized') {
      await razorpay.payments.capture(paymentId, record.amount, record.currency);
      remotePayment = await razorpay.payments.fetch(paymentId);
    }
    if (remotePayment.status !== 'captured') return res.status(409).json({ message: 'Razorpay has not captured this payment yet' });

    record.razorpayPaymentId = paymentId;
    record.status = 'captured';
    record.paidAt = new Date();
    await record.save();

    if (record.bookingId) {
      const booking = await Booking.findById(record.bookingId);
      if (!booking) return res.status(404).json({ message: 'Payment was captured but its booking no longer exists' });
      if (booking.bookingStatus === 'pending_payment') {
        if (booking.paymentExpiresAt <= new Date()) {
          await razorpay.payments.refund(paymentId);
          record.status = 'refunded';
          await record.save();
          await notify(booking.userId, 'payment', 'Refund processed', `A refund for reservation ${booking.bookingId} was processed.`, booking._id);
          booking.bookingStatus = 'expired';
          await booking.save();
          const stillBooked = await Booking.exists({ parkingSlotId: booking.parkingSlotId, bookingStatus: { $in: ['reserved', 'occupied', 'pending_payment'] } });
          if (!stillBooked) await ParkingSlot.findByIdAndUpdate(booking.parkingSlotId, { status: 'available' });
          return res.status(409).json({ message: 'Reservation expired during payment. Razorpay refund has been requested.' });
        }
        if (booking.priceBreakdown.couponCode) {
          const coupon = await Coupon.findOneAndUpdate({
            code: booking.priceBreakdown.couponCode,
            isActive: true,
            $expr: { $or: [{ $eq: ['$usageLimit', null] }, { $lt: ['$usedCount', '$usageLimit'] }] }
          }, { $inc: { usedCount: 1 } }, { new: true });
          if (!coupon) {
            await razorpay.payments.refund(paymentId);
            record.status = 'refunded';
            await record.save();
            await notify(booking.userId, 'payment', 'Refund processed', `A refund for reservation ${booking.bookingId} was processed.`, booking._id);
            booking.bookingStatus = 'cancelled';
            await booking.save();
            const stillBooked = await Booking.exists({ parkingSlotId: booking.parkingSlotId, bookingStatus: { $in: ['reserved', 'occupied', 'pending_payment'] } });
            if (!stillBooked) await ParkingSlot.findByIdAndUpdate(booking.parkingSlotId, { status: 'available' });
            return res.status(409).json({ message: 'Coupon limit was reached during checkout. A Razorpay refund has been requested.' });
          }
        }
        booking.bookingStatus = 'reserved';
        booking.paymentStatus = 'paid';
        booking.paymentDueAmount = 0;
        await booking.save();
        await notify(booking.userId, 'booking', 'Reservation confirmed', `Reservation ${booking.bookingId} is confirmed.`, booking._id);
      } else if (booking.bookingStatus === 'completed' && booking.paymentDueAmount > 0) {
        booking.paymentDueAmount = Math.max(0, booking.paymentDueAmount - record.amount / 100);
        booking.paymentStatus = booking.paymentDueAmount === 0 ? 'paid' : 'partially_paid';
        await booking.save();
        await notify(booking.userId, 'payment', 'Late fee payment received', `Payment for reservation ${booking.bookingId} was received.`, booking._id);
      } else {
        await razorpay.payments.refund(paymentId);
        record.status = 'refunded';
        await record.save();
        await notify(booking.userId, 'payment', 'Refund processed', `A refund for reservation ${booking.bookingId} was processed.`, booking._id);
        return res.status(409).json({ message: 'Reservation changed during checkout. A Razorpay refund has been requested.' });
      }
    }
    if (record.subscriptionId) {
      const subscription = await Subscription.findOne({ _id: record.subscriptionId, userId: req.user._id });
      if (subscription?.status === 'pending_payment' && subscription.paymentExpiresAt > new Date()) {
        const startsOn = campusDateTime().date;
        subscription.startsOn = startsOn;
        subscription.expiresOn = addMonth(startsOn);
        subscription.status = 'active';
        await subscription.save();
        await notify(req.user._id, 'subscription', 'Monthly pass activated', `Your pass is valid through ${subscription.expiresOn}.`);
      } else {
        await razorpay.payments.refund(paymentId);
        record.status = 'refunded';
        await record.save();
        await notify(req.user._id, 'payment', 'Refund processed', 'A refund for your monthly pass payment was processed.');
        if (subscription?.status === 'pending_payment') {
          subscription.status = 'expired';
          await subscription.save();
        }
        return res.status(409).json({ message: 'Monthly pass changed during checkout. A Razorpay refund has been requested.' });
      }
    }
    await notify(req.user._id, 'payment', 'Payment successful', `Payment of ₹${(record.amount / 100).toFixed(2)} was received.`, record.bookingId);
    res.json({ message: 'Payment verified successfully', payment: record });
  } catch (error) {
    res.status(502).json({ message: error.message || 'Unable to verify Razorpay payment' });
  }
};

exports.markFailed = async (req, res) => {
  const { orderId, paymentId } = req.body;
  if (!orderId) return res.status(400).json({ message: 'Razorpay order ID is required' });
  const payment = await Payment.findOneAndUpdate(
    { razorpayOrderId: orderId, userId: req.user._id, status: 'created' },
    { $set: { status: 'failed', ...(paymentId ? { razorpayPaymentId: paymentId } : {}) } },
    { new: true }
  );
  if (!payment) return res.status(404).json({ message: 'Pending payment order not found' });
  const booking = payment.bookingId ? await Booking.findById(payment.bookingId).select('bookingId') : null;
  const message = payment.bookingId
    ? `Payment for reservation ${booking?.bookingId || 'your reservation'} was not completed.`
    : 'Your monthly pass payment was not completed.';
  await notify(payment.userId, 'payment', 'Payment failed', message, payment.bookingId);
  res.json({ message: 'Payment failure recorded', payment });
};

exports.myPayments = async (req, res) => res.json(await Payment.find({ userId: req.user._id })
  .populate('bookingId', 'bookingId bookingDate bookingStatus')
  .populate('subscriptionId', 'status startsOn expiresOn')
  .sort({ createdAt: -1 }));

exports.bookingPayments = async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  if (req.user.role !== 'admin' && booking.userId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot view payments for this booking' });
  }
  res.json(await Payment.find({ bookingId: booking._id }).sort({ createdAt: -1 }));
};

exports.allPayments = async (_req, res) => res.json(await Payment.find()
  .populate('userId', 'name email')
  .populate('bookingId', 'bookingId')
  .populate('subscriptionId', 'status')
  .sort({ createdAt: -1 }));

