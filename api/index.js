const app = require('../server/server');
const connectDB = require('../server/config/db');

let databasePromise;

module.exports = async (req, res) => {
  if (!databasePromise) databasePromise = connectDB();

  try {
    await databasePromise;
  } catch (error) {
    databasePromise = undefined;
    return res.status(500).json({ message: error.message });
  }

  return app(req, res);
};
