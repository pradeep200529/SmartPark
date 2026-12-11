const ParkingSlot = require('../models/ParkingSlot');
const ParkingLocation = require('../models/ParkingLocation');
const Booking = require('../models/Booking');
const Notification = require('../models/Notification');
const getSlotAvailability = require('../utils/slotAvailability');

exports.getSlots = async (_req, res) => {
  const slots = await ParkingSlot.find().sort({ slotNumber: 1 });
  res.json(slots);
};

exports.getAvailableSlots = async (_req, res) => {
  const { slots } = await getSlotAvailability(true);
  res.json(slots.filter(slot => slot.status === 'available'));
};

exports.getCampusAvailability = async (req, res) => {
  res.json(await getSlotAvailability(req.query.includeSlots === 'true'));
};

exports.getLocations = async (_req, res) => {
  const locations = await ParkingLocation.find().sort({ name: 1 });
  res.json(locations);
};

exports.getAvailability = async (req, res) => {
  const { date } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
    return res.status(400).json({ message: 'A date in YYYY-MM-DD format is required' });
  }
  const bookings = await Booking.find({
    parkingSlotId: req.params.id,
    bookingDate: date,
    bookingStatus: { $in: ['pending_payment', 'reserved', 'occupied'] }
  }).select('startTime endTime bookingStatus').sort({ startTime: 1 });
  res.json(bookings);
};

exports.createSlot = async (req, res) => {
  try {
    const slot = await ParkingSlot.create(req.body);
    await ParkingLocation.updateOne(
      { name: slot.location },
      { $setOnInsert: { name: slot.location } },
      { upsert: true }
    );
    res.status(201).json(slot);
  } catch (error) {
    res.status(400).json({ message: error.code === 11000 ? 'Slot number already exists' : error.message });
  }
};

exports.updateSlot = async (req, res) => {
  const slot = await ParkingSlot.findByIdAndUpdate(req.params.id, req.body, {
    new: true, runValidators: true
  });
  if (!slot) return res.status(404).json({ message: 'Parking slot not found' });
  await ParkingLocation.updateOne({ name: slot.location }, { $setOnInsert: { name: slot.location } }, { upsert: true });
  if (slot.status === 'maintenance') {
    const bookings = await Booking.find({
      parkingSlotId: slot._id,
      bookingStatus: { $in: ['pending_payment', 'reserved', 'occupied'] }
    }).select('_id userId bookingId bookingDate startTime endTime');
    const existing = await Notification.find({
      bookingId: { $in: bookings.map(booking => booking._id) },
      type: 'announcement',
      title: 'Campus parking maintenance announcement'
    }).select('bookingId');
    const notifiedBookingIds = new Set(existing.map(notification => notification.bookingId.toString()));
    const affectedBookings = bookings.filter(booking => !notifiedBookingIds.has(booking._id.toString()));
    try {
      if (affectedBookings.length) await Notification.insertMany(affectedBookings.map(booking => ({
        userId: booking.userId,
        bookingId: booking._id,
        type: 'announcement',
        title: 'Campus parking maintenance announcement',
        message: `Slot ${slot.slotNumber} at ${slot.location} is under maintenance. Reservation ${booking.bookingId} on ${booking.bookingDate} from ${booking.startTime} to ${booking.endTime} may be affected.`
      })));
    } catch (error) {
      console.error('Unable to create maintenance notifications:', error);
      return res.status(500).json({ message: 'Slot was updated, but maintenance notifications could not be saved.' });
    }
  }
  res.json(slot);
};

exports.deleteSlot = async (req, res) => {
  const active = await Booking.exists({
    parkingSlotId: req.params.id,
    bookingStatus: { $in: ['reserved', 'occupied'] }
  });
  if (active) return res.status(409).json({ message: 'Slot cannot be deleted while it has an active reservation' });
  const slot = await ParkingSlot.findByIdAndDelete(req.params.id);
  if (!slot) return res.status(404).json({ message: 'Parking slot not found' });
  res.json({ message: 'Parking slot deleted' });
};
