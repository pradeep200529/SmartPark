require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const connectDB = require('./config/db');

const app = express();
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use((req, res, next) => cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);

    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      return callback(new Error('Not allowed by CORS'));
    }

    const requestHosts = [req.get('x-forwarded-host'), req.get('host')]
      .filter(Boolean)
      .flatMap((host) => host.split(',').map((value) => value.trim()));
    if (requestHosts.includes(originHost)) return callback(null, true);

    callback(new Error('Not allowed by CORS'));
  },
  credentials: true
})(req, res, next));
app.use(express.json());
app.use(morgan('dev'));

app.get('/api/health', async (_req, res, next) => {
  try {
    await connectDB();
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    next(error);
  }
});
app.use((_req, _res, next) => {
  connectDB().then(() => next(), next);
});
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/slots', require('./routes/slotRoutes'));
app.use('/api/bookings', require('./routes/bookingRoutes'));
app.use('/api/pricing', require('./routes/pricingRoutes'));
app.use('/api/payments', require('./routes/paymentRoutes'));
app.use('/api/subscriptions', require('./routes/subscriptionRoutes'));
app.use('/api/engagement', require('./routes/engagementRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || 'Internal server error' });
});

const start = async () => {
  await connectDB();
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`SmartPark server running on port ${port}`));
};

if (require.main === module) {
  start().catch((error) => {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  });
}

module.exports = app;
