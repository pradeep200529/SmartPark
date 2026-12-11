const crypto = require('crypto');
const QRCode = require('qrcode');
const Razorpay = require('razorpay');
const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const Payment = require('../models/Payment');
const Vehicle = require('../models/Vehicle');
const ReservationLock = require('../models/ReservationLock');
const campusDateTime = require('../utils/campusTime');
const { calculateQuote, getPricing } = require('../utils/pricing');
const notify = require('../utils/notifications');

const overlaps = (startA, endA, startB, endB) => startA < endB && endA > startB;

exports.estimateBooking = async (req, res) => {
  try {
    res.json(await calculateQuote({ ...req.body, userId: req.user._id }));
  } catch (error) {
    res.status(error.status || 400).json({ message: error.message || 'Unable to calculate reservation cost' });
  }
};

exports.createBooking = async (req, res) => {
  let reservationLockId;
  try {
    const { parkingSlotId, bookingDate, startTime, endTime, vehicleNumber, vehicleType, evChargingHours, couponCode } = req.body;
    if (!parkingSlotId || !bookingDate || !startTime || !endTime || !vehicleNumber || !vehicleType) {
      return res.status(400).json({ message: 'All reservation fields are required' });
    }
    if (startTime >= endTime) {
      return res.status(400).json({ message: 'Expected exit time must be after entry time' });
    }
    const current = campusDateTime();
    if (bookingDate < current.date || (bookingDate === current.date && startTime <= current.time)) {
      return res.status(400).json({ message: 'Reservation must start in the future' });
    }
    const quote = await calculateQuote({
      slotId: parkingSlotId, vehicleType, bookingDate, startTime, endTime, evChargingHours, couponCode, userId: req.user._id
    });
    const latestBookingDate = new Date(`${current.date}T00:00:00.000Z`);
    latestBookingDate.setUTCDate(latestBookingDate.getUTCDate() + 7);
    if (bookingDate > latestBookingDate.toISOString().slice(0, 10)) {
      return res.status(400).json({ message: 'Reservations can be made up to 7 days in advance' });
    }

    reservationLockId = crypto.randomBytes(16).toString('hex');
    const lockFilter = { parkingSlotId, bookingDate };
    const lockUpdate = { $set: { lockId: reservationLockId, expiresAt: new Date(Date.now() + 30000) } };
    const staleLock = await ReservationLock.findOneAndUpdate(
      { ...lockFilter, expiresAt: { $lte: new Date() } },
      lockUpdate,
      { new: true }
    );
    if (!staleLock) {
      try {
        await ReservationLock.create({ ...lockFilter, lockId: reservationLockId, expiresAt: new Date(Date.now() + 30000) });
      } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Another reservation is being confirmed for this slot. Please retry.' });
        throw error;
      }
    }

    const slot = await ParkingSlot.findById(parkingSlotId).select('status');
    if (!slot) return res.status(404).json({ message: 'Parking slot not found' });
    if (slot.status === 'maintenance') return res.status(409).json({ message: 'This slot is under maintenance' });
    if (slot.status === 'occupied') return res.status(409).json({ message: 'This slot is currently occupied' });

    const conflicting = await Booking.find({
      parkingSlotId,
      bookingDate,
      $or: [
        { bookingStatus: { $in: ['reserved', 'occupied'] } },
        { bookingStatus: 'pending_payment', paymentExpiresAt: { $gt: new Date() } }
      ]
    });
    if (conflicting.some((item) => overlaps(startTime, endTime, item.startTime, item.endTime))) {
      return res.status(409).json({ message: 'This slot is already reserved for the selected time period' });
    }

    const vehicle = await Vehicle.findOneAndUpdate(
      { userId: req.user._id, registrationNumber: vehicleNumber.trim().toUpperCase() },
      { $set: { vehicleType } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    const paymentRequired = quote.total > 0;
    const booking = await Booking.create({
      bookingId: `SP-${Date.now().toString().slice(-8)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      userId: req.user._id,
      parkingSlotId,
      bookingDate,
      startTime,
      endTime,
      vehicleType,
      vehicleId: vehicle._id,
      vehicleNumber,
      evChargingHours: quote.chargingHours,
      priceBreakdown: quote,
      paymentStatus: paymentRequired ? 'unpaid' : 'paid',
      paymentDueAmount: quote.total,
      paymentExpiresAt: paymentRequired ? new Date(Date.now() + 10 * 60 * 1000) : undefined,
      bookingStatus: paymentRequired ? 'pending_payment' : 'reserved'
    });
    await updateSlotAfterBookingChange(parkingSlotId);
    const populated = await booking.populate(['userId', 'parkingSlotId']);
    await notify(req.user._id, 'booking', paymentRequired ? 'Payment required' : 'Reservation confirmed',
      paymentRequired ? `Complete payment within 10 minutes to confirm ${booking.bookingId}.` : `Reservation ${booking.bookingId} is confirmed.`, booking._id);
    res.status(201).json(populated);
  } catch (error) {
    res.status(error.status || 400).json({ message: error.message });
  } finally {
    if (reservationLockId) await ReservationLock.deleteOne({ lockId: reservationLockId });
  }
};

exports.myBookings = async (req, res) => {
  const bookings = await Booking.find({ userId: req.user._id })
    .populate('parkingSlotId')
    .sort({ createdAt: -1 });
  res.json(bookings);
};

exports.activeBookingsForMap = async (req, res) => {
  const filter = { bookingStatus: { $in: ['pending_payment', 'reserved', 'occupied'] } };
  if (req.user.role !== 'admin') filter.userId = req.user._id;
  const query = Booking.find(filter)
    .select('bookingId userId parkingSlotId bookingDate startTime endTime vehicleType vehicleNumber bookingStatus')
    .sort({ bookingDate: 1, startTime: 1 });
  if (req.user.role === 'admin') query.populate('userId', 'name');
  res.json(await query);
};

exports.allBookings = async (_req, res) => {
  const bookings = await Booking.find()
    .populate('userId', 'name email studentId')
    .populate('parkingSlotId')
    .sort({ createdAt: -1 });
  res.json(bookings);
};

exports.getBooking = async (req, res) => {
  const booking = await Booking.findById(req.params.id)
    .populate('parkingSlotId')
    .populate('userId', 'name email studentId');
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  const ownerId = booking.userId?._id?.toString() || booking.userId?.toString();
  if (req.user.role !== 'admin' && ownerId !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot view this booking receipt' });
  }
  res.json(booking);
};

exports.getBookingQr = async (req, res) => {
  const booking = await Booking.findById(req.params.id).select('+qrToken');
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  if (req.user.role !== 'admin' && booking.userId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot view this reservation QR code' });
  }
  if (booking.bookingStatus !== 'reserved' || booking.paymentStatus !== 'paid') {
    return res.status(409).json({ message: 'A paid, confirmed reservation is required for a QR code' });
  }
  const payload = `SMARTPARK|${booking.bookingId}|${booking.qrToken}`;
  res.json({ qrCode: await QRCode.toDataURL(payload), payload });
};

exports.verifyQr = async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Only parking staff can verify reservation QR codes' });
  const parts = String(req.body.payload || '').split('|');
  if (parts.length !== 3 || parts[0] !== 'SMARTPARK') {
    return res.status(400).json({ message: 'This is not a valid SmartPark reservation QR code' });
  }
  const booking = await Booking.findOne({ bookingId: parts[1], qrToken: parts[2] }).select('+qrToken');
  if (!booking) return res.status(404).json({ message: 'Reservation QR code was not found' });
  if (booking.bookingStatus !== 'reserved') {
    return res.status(409).json({ message: 'This QR code has already been checked in or is no longer valid' });
  }
  const current = campusDateTime();
  if (booking.bookingDate !== current.date || current.time < booking.startTime || current.time > booking.endTime) {
    return res.status(409).json({ message: 'This reservation is outside its check-in window' });
  }
  const checkIn = await Booking.findOneAndUpdate(
    { _id: booking._id, bookingStatus: 'reserved', qrToken: parts[2] },
    { $set: { bookingStatus: 'occupied', actualEntryTime: new Date() } },
    { new: true }
  ).populate('parkingSlotId');
  if (!checkIn) return res.status(409).json({ message: 'This QR code has already been used' });
  await ParkingSlot.findByIdAndUpdate(booking.parkingSlotId, { status: 'occupied' });
  await notify(booking.userId, 'booking', 'Parking session started', `Parking session for ${booking.bookingId} has started.`, booking._id);
  res.json({ message: 'Reservation verified and checked in', booking: checkIn });
};

exports.cancelBooking = async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  if (req.user.role !== 'admin' && booking.userId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot cancel this booking' });
  }
  if (!['pending_payment', 'reserved'].includes(booking.bookingStatus)) {
    return res.status(409).json({ message: 'This booking cannot be cancelled' });
  }
  const now = new Date();
  if (req.user.role !== 'admin') {
    const current = campusDateTime(now);
    if (current.date > booking.bookingDate || (current.date === booking.bookingDate && current.time >= booking.startTime)) {
      return res.status(409).json({ message: 'Booking can only be cancelled before its start time' });
    }
  }
  const capturedPayments = await Payment.find({ bookingId: booking._id, status: 'captured' });
  if (capturedPayments.length) {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return res.status(503).json({ message: 'Razorpay is not configured to refund this reservation' });
    }
    const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    try {
      for (const payment of capturedPayments) {
        if (!payment.razorpayPaymentId) return res.status(409).json({ message: 'A captured payment is missing its provider reference' });
        const refund = await razorpay.payments.refund(payment.razorpayPaymentId, { amount: payment.amount });
        payment.status = 'refunded';
        payment.razorpayRefundId = refund.id;
        await payment.save();
        await notify(booking.userId, 'payment', 'Refund processed',
          `A refund of ₹${(payment.amount / 100).toFixed(2)} for reservation ${booking.bookingId} was processed.`, booking._id);
      }
      booking.paymentStatus = 'refunded';
      booking.paymentDueAmount = 0;
    } catch (error) {
      return res.status(502).json({ message: error.message || 'Unable to refund captured payment; reservation was not cancelled' });
    }
  }
  booking.bookingStatus = 'cancelled';
  await booking.save();
  await updateSlotAfterBookingChange(booking.parkingSlotId);
  await notify(booking.userId, 'cancellation', 'Reservation cancelled', `Reservation ${booking.bookingId} was cancelled.`, booking._id);
  res.json(booking);
};

exports.checkInBooking = async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  if (req.user.role !== 'admin' && booking.userId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot check in for this booking' });
  }
  if (booking.bookingStatus !== 'reserved') {
    return res.status(409).json({ message: 'Only a reserved booking can be checked in' });
  }

  const now = new Date();
  const { date, time } = campusDateTime(now);
  if (booking.bookingDate !== date || time < booking.startTime || time > booking.endTime) {
    return res.status(409).json({ message: 'Check-in is available only during the reserved time window' });
  }
  const slot = await ParkingSlot.findById(booking.parkingSlotId);
  if (!slot || slot.status === 'maintenance') {
    return res.status(409).json({ message: 'This parking slot is not available for check-in' });
  }

  booking.bookingStatus = 'occupied';
  booking.actualEntryTime = now;
  await booking.save();
  await ParkingSlot.findByIdAndUpdate(booking.parkingSlotId, { status: 'occupied' });
  await notify(booking.userId, 'booking', 'Parking session started', `Parking session for ${booking.bookingId} has started.`, booking._id);
  res.json(booking);
};

exports.releaseBooking = async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: 'Booking not found' });
  if (req.user.role !== 'admin' && booking.userId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot release this booking' });
  }
  if (booking.bookingStatus !== 'occupied') {
    return res.status(409).json({ message: 'Check in before releasing this parking slot' });
  }
  const now = new Date();
  const current = campusDateTime(now);
  const actualMinutes = Date.parse(`${current.date}T${current.time}:00Z`);
  const scheduledMinutes = Date.parse(`${booking.bookingDate}T${booking.endTime}:00Z`);
  const lateHours = Math.max(0, Math.ceil((actualMinutes - scheduledMinutes) / 3600000));
  if (lateHours) {
    const pricing = await getPricing();
    const lateFee = lateHours * pricing.lateExitFeePerHour;
    booking.priceBreakdown.lateFee = lateFee;
    booking.priceBreakdown.additionalCharges = lateFee;
    booking.priceBreakdown.total += lateFee;
    booking.paymentDueAmount += lateFee;
    booking.paymentStatus = 'partially_paid';
  }
  booking.actualExitTime = now;
  booking.bookingStatus = 'completed';
  await booking.save();
  await updateSlotAfterBookingChange(booking.parkingSlotId);
  if (lateHours) await notify(booking.userId, 'late_exit', 'Late exit charge added',
    `Late exit added ₹${booking.priceBreakdown.lateFee.toFixed(2)} to ${booking.bookingId}.`, booking._id);
  res.json(booking);
};

async function updateSlotAfterBookingChange(slotId) {
  const slot = await ParkingSlot.findById(slotId);
  if (!slot || slot.status === 'maintenance') return;
  const occupied = await Booking.exists({
    parkingSlotId: slotId,
    bookingStatus: 'occupied'
  });
  if (occupied) {
    await ParkingSlot.findByIdAndUpdate(slotId, { status: 'occupied' });
  } else {
    const reserved = await Booking.exists({ parkingSlotId: slotId, bookingStatus: { $in: ['pending_payment', 'reserved'] } });
    await ParkingSlot.findByIdAndUpdate(slotId, { status: reserved ? 'reserved' : 'available' });
  }
}
