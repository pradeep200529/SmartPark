const mongoose = require('mongoose');

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri || uri.includes('YOUR_PASSWORD')) {
    throw new Error(
      'MONGODB_URI is missing or contains a placeholder password. Set it to a valid MongoDB connection string in server/.env.'
    );
  }

  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.host}`);
};

module.exports = connectDB;
