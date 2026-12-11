const User = require('../models/User');
const ParkingSlot = require('../models/ParkingSlot');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const getSlotAvailability = require('../utils/slotAvailability');
const campusDateTime = require('../utils/campusTime');
const campusDateStart = require('../utils/campusDateStart');

exports.dashboard = async (_req, res) => {
  const [totalUsers, availability, activeReservations, totalBookings, recentBookings] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    getSlotAvailability(),
    Booking.countDocuments({ bookingStatus: { $in: ['reserved', 'occupied'] } }),
    Booking.countDocuments(),
    Booking.find().populate('userId', 'name email').populate('parkingSlotId').sort({ createdAt: -1 }).limit(5)
  ]);
  const { date } = campusDateTime();
  const dateAtUtc = new Date(`${date}T00:00:00Z`);
  const day = dateAtUtc.getUTCDay();
  const monday = new Date(dateAtUtc);
  monday.setUTCDate(monday.getUTCDate() - ((day + 6) % 7));
  const month = new Date(Date.UTC(dateAtUtc.getUTCFullYear(), dateAtUtc.getUTCMonth(), 1));
  const dateKey = (dateValue) => dateValue.toISOString().slice(0, 10);
  const windows = [
    campusDateStart(date),
    campusDateStart(dateKey(monday)),
    campusDateStart(dateKey(month))
  ];
  const revenueFor = async (start) => {
    const result = await Payment.aggregate([
      { $match: { status: 'captured', paidAt: { $gte: start, $lte: new Date() } } },
      { $group: { _id: null, paise: { $sum: '$amount' } } }
    ]);
    return (result[0]?.paise || 0) / 100;
  };
  const [dailyRevenue, weeklyRevenue, monthlyRevenue] = await Promise.all(windows.map(revenueFor));
  res.json({
    totalUsers,
    ...availability,
    activeReservations,
    totalBookings,
    dailyRevenue,
    weeklyRevenue,
    monthlyRevenue,
    recentBookings
  });
};

exports.users = async (_req, res) => {
  const users = await User.find({ role: 'user' }).select('-password').sort({ createdAt: -1 });
  res.json(users);
};

exports.updateUserStatus = async (req, res) => {
  if (req.params.id === req.user._id.toString()) {
    return res.status(400).json({ message: 'You cannot deactivate your own administrator account' });
  }
  const isActive = req.body.isActive;
  if (typeof isActive !== 'boolean') return res.status(400).json({ message: 'isActive must be true or false' });
  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'user' },
    { $set: { isActive } },
    { new: true, runValidators: true }
  ).select('-password');
  if (!user) return res.status(404).json({ message: 'User not found' });
  res.json(user);
};

exports.reports = async (req, res) => {
  const { from, to } = req.query;
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
  if ((from && !isDate(from)) || (to && !isDate(to))) {
    return res.status(400).json({ message: 'Date filters must use YYYY-MM-DD format' });
  }
  if (from && to && from > to) {
    return res.status(400).json({ message: '"From" date must be on or before "to" date' });
  }

  const bookingDate = {};
  if (from) bookingDate.$gte = from;
  if (to) bookingDate.$lte = to;
  const match = Object.keys(bookingDate).length ? { bookingDate } : {};
  const [totalBookings, statusCounts, dailyBookings, slotCounts] = await Promise.all([
    Booking.countDocuments(match),
    Booking.aggregate([
      { $match: match },
      { $group: { _id: '$bookingStatus', count: { $sum: 1 } } }
    ]),
    Booking.aggregate([
      { $match: match },
      { $group: { _id: '$bookingDate', count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    Booking.aggregate([
      { $match: match },
      { $group: { _id: '$parkingSlotId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 8 }
    ])
  ]);
  const slots = await ParkingSlot.find({ _id: { $in: slotCounts.map((item) => item._id) } }).select('slotNumber location');
  const slotMap = new Map(slots.map((slot) => [slot._id.toString(), slot]));

  const paymentMatch = { status: 'captured' };
  if (from || to) {
    paymentMatch.paidAt = {};
    if (from) paymentMatch.paidAt.$gte = campusDateStart(from);
    if (to) {
      const afterTo = new Date(`${to}T00:00:00Z`);
      afterTo.setUTCDate(afterTo.getUTCDate() + 1);
      paymentMatch.paidAt.$lt = campusDateStart(afterTo.toISOString().slice(0, 10));
    }
  }
  const [revenueResult, dailyRevenue] = await Promise.all([
    Payment.aggregate([{ $match: paymentMatch }, { $group: { _id: null, totalPaise: { $sum: '$amount' } } }]),
    Payment.aggregate([
      { $match: paymentMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: process.env.CAMPUS_TIME_ZONE || 'UTC' } }, totalPaise: { $sum: '$amount' } } },
      { $sort: { _id: 1 } }
    ])
  ]);
  res.json({
    totalBookings,
    revenue: (revenueResult[0]?.totalPaise || 0) / 100,
    dailyRevenue: dailyRevenue.map((item) => ({ date: item._id, amount: item.totalPaise / 100 })),
    statuses: Object.fromEntries(statusCounts.map((item) => [item._id, item.count])),
    dailyBookings: dailyBookings.map((item) => ({ date: item._id, count: item.count })),
    mostUsedSlots: slotCounts.map((item) => ({
      slotNumber: slotMap.get(item._id.toString())?.slotNumber || 'Deleted slot',
      location: slotMap.get(item._id.toString())?.location || '',
      bookings: item.count
    }))
  });
};
