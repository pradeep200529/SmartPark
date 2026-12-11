const Notification = require('../models/Notification');

const notify = (userId, type, title, message, bookingId) => Notification.create({
  userId, type, title, message, ...(bookingId ? { bookingId } : {})
});

module.exports = notify;
