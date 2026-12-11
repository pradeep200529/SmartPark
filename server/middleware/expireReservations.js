const Booking = require('../models/Booking');
const ParkingSlot = require('../models/ParkingSlot');
const Notification = require('../models/Notification');
const campusDateTime = require('../utils/campusTime');

const expireReservations = async (_req, _res, next) => {
  try {
    const { date, time } = campusDateTime();
    const now = new Date();
    const expired = await Booking.find({
      $or: [
        {
          bookingStatus: 'reserved',
          $or: [
            { bookingDate: { $lt: date } },
            { bookingDate: date, endTime: { $lte: time } }
          ]
        },
        { bookingStatus: 'pending_payment', paymentExpiresAt: { $lte: now } }
      ]
    }).select('parkingSlotId userId bookingId bookingStatus');
    if (expired.length) {
      await Booking.updateMany(
        { _id: { $in: expired.map((booking) => booking._id) } },
        { $set: { bookingStatus: 'expired' } }
      );
      await Notification.insertMany(expired.map((booking) => ({
        userId: booking.userId,
        bookingId: booking._id,
        type: 'expiry',
        title: booking.bookingStatus === 'pending_payment' ? 'Payment window expired' : 'Reservation expired',
        message: booking.bookingStatus === 'pending_payment'
          ? `Payment for ${booking.bookingId} was not completed in time.`
          : `Reservation ${booking.bookingId} has ended.`
      })));

      const slotIds = [...new Set(expired.map((booking) => booking.parkingSlotId.toString()))];
      for (const slotId of slotIds) {
        const slot = await ParkingSlot.findById(slotId);
        if (!slot || slot.status === 'maintenance') continue;
        const occupied = await Booking.exists({ parkingSlotId: slotId, bookingStatus: 'occupied' });
        const reserved = await Booking.exists({ parkingSlotId: slotId, bookingStatus: { $in: ['reserved', 'pending_payment'] } });
        slot.status = occupied ? 'occupied' : reserved ? 'reserved' : 'available';
        await slot.save();
      }
    }

    const reminderWindowEnd = campusDateTime(new Date(now.getTime() + 30 * 60 * 1000));
    const endingSoonDateFilter = reminderWindowEnd.date === date
      ? { bookingDate: date, endTime: { $gt: time, $lte: reminderWindowEnd.time } }
      : { $or: [
        { bookingDate: date, endTime: { $gt: time } },
        { bookingDate: reminderWindowEnd.date, endTime: { $lte: reminderWindowEnd.time } }
      ] };
    const upcoming = await Booking.find({
      bookingStatus: 'reserved',
      ...endingSoonDateFilter
    }).select('_id userId bookingId');
    for (const booking of upcoming) {
      const alreadyNotified = await Notification.exists({ bookingId: booking._id, type: 'expiry' });
      if (!alreadyNotified) await Notification.create({
        userId: booking.userId,
        bookingId: booking._id,
        type: 'expiry',
        title: 'Parking expiry reminder',
        message: `Reservation ${booking.bookingId} ends within 30 minutes.`
      });
    }

    const startingSoonDateFilter = reminderWindowEnd.date === date
      ? { bookingDate: date, startTime: { $gt: time, $lte: reminderWindowEnd.time } }
      : { $or: [
        { bookingDate: date, startTime: { $gt: time } },
        { bookingDate: reminderWindowEnd.date, startTime: { $lte: reminderWindowEnd.time } }
      ] };
    const startingSoon = await Booking.find({
      bookingStatus: 'reserved',
      ...startingSoonDateFilter
    }).select('_id userId bookingId');
    for (const booking of startingSoon) {
      const alreadyNotified = await Notification.exists({ bookingId: booking._id, type: 'reminder' });
      if (!alreadyNotified) await Notification.create({
        userId: booking.userId,
        bookingId: booking._id,
        type: 'reminder',
        title: 'Upcoming reservation reminder',
        message: `Reservation ${booking.bookingId} starts within 30 minutes.`
      });
    }

    next();
  } catch (error) {
    next(error);
  }
};

module.exports = expireReservations;
