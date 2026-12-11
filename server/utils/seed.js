require('dotenv').config();
const connectDB = require('../config/db');
const User = require('../models/User');
const ParkingSlot = require('../models/ParkingSlot');
const ParkingLocation = require('../models/ParkingLocation');

const slots = [
  ['A1','Car','North Zone'],['A2','Car','North Zone'],['A3','Bike','North Zone'],['A4','Car','North Zone'],['A5','Car','North Zone'],['A6','Bike','North Zone'],
  ['B1','Any','West Zone'],['B2','Any','West Zone'],['B3','Bike','West Zone'],['B4','Car','West Zone'],['B5','Car','West Zone'],['B6','Any','West Zone'],
  ['C1','Car','Main Library'],['C2','Car','Main Library'],['C3','Any','Main Library'],['C4','Bike','Main Library'],['C5','Bike','Main Library'],['C6','Car','Main Library'],
  ['C7','Electric Vehicle','Main Library',true],['C8','Electric Vehicle','Main Library',true]
];

const seedSlots = async () => {
  for (const [slotNumber, vehicleType, location, evChargingAvailable=false] of slots) {
    await ParkingSlot.updateOne(
      { slotNumber },
      { $setOnInsert: { slotNumber, vehicleType, location, evChargingAvailable, status: 'available' } },
      { upsert: true }
    );
    await ParkingLocation.updateOne({ name: location }, { $setOnInsert: { name: location } }, { upsert: true });
  }
};

const seed = async () => {
  await connectDB();
  if (process.argv.includes('--slots-only')) {
    await seedSlots();
    console.log(`Parking slots ready: ${slots.length}`);
    process.exit(0);
  }

  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD before running npm run seed');

  let admin = await User.findOne({ email: adminEmail.toLowerCase() }).select('+password');
  if (admin) {
    admin.name = 'SmartPark Administrator';
    admin.password = adminPassword;
    admin.role = 'admin';
    await admin.save();
  } else {
    await User.create({
      name: 'SmartPark Administrator',
      email: adminEmail,
      password: adminPassword,
      role: 'admin'
    });
  }

  await seedSlots();
  console.log(`Seed complete: admin ${adminEmail} and ${slots.length} parking slots`);
  process.exit(0);
};

seed().catch(error => { console.error(error.message); process.exit(1); });
