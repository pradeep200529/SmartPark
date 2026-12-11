const mongoose = require('mongoose');

const feedbackSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  category: { type: String, enum: ['facility', 'complaint', 'suggestion'], default: 'facility' },
  rating: { type: Number, min: 1, max: 5 },
  message: { type: String, required: true, trim: true, maxlength: 2000 },
  status: { type: String, enum: ['open', 'responded', 'closed'], default: 'open' },
  response: { type: String, trim: true, maxlength: 2000, default: '' },
  respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

module.exports = mongoose.model('Feedback', feedbackSchema);
