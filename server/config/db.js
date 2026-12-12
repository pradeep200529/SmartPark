const mongoose = require('mongoose');

let connectionPromise;

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri || uri.includes('YOUR_PASSWORD')) {
    throw new Error(
      'MONGODB_URI is missing or contains a placeholder password. Set it in server/.env for local development or your hosting provider environment settings for deployment.'
    );
  }

  if (mongoose.connection.readyState === 1) return;
  if (!connectionPromise || mongoose.connection.readyState === 0) {
    connectionPromise = mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 })
      .then(() => {
        console.log(`MongoDB connected: ${mongoose.connection.host}`);
      })
      .catch((error) => {
        connectionPromise = null;
        throw error;
      });
  }

  await connectionPromise;
};

module.exports = connectDB;
