const ParkingSlot = require('../models/ParkingSlot');

const ZONES = ['North Zone', 'South Zone', 'East Zone', 'West Zone'];
const STATUS_FIELDS = {
  available: 'availableSlots',
  reserved: 'reservedSlots',
  occupied: 'occupiedSlots',
  maintenance: 'maintenanceSlots'
};

const emptyCounts = () => ({
  totalSlots: 0,
  availableSlots: 0,
  reservedSlots: 0,
  occupiedSlots: 0,
  maintenanceSlots: 0
});

const getZoneName = (slot) => slot.zone ||
  ZONES.find(zone => String(slot.location || '').toLowerCase().includes(zone.split(' ')[0].toLowerCase())) ||
  'Unassigned Zone';

const getSlotAvailability = async (includeSlots = false) => {
  const query = ParkingSlot.find().sort({ slotNumber: 1 });
  if (!includeSlots) query.select('zone location status');
  const slots = await query;
  const totals = emptyCounts();
  const zones = [...ZONES, 'Unassigned Zone'].map(name => ({
    name,
    ...emptyCounts(),
    ...(includeSlots ? { slots: [] } : {})
  }));
  const zoneByName = new Map(zones.map(zone => [zone.name, zone]));

  for (const slot of slots) {
    const zone = zoneByName.get(getZoneName(slot)) || zoneByName.get('Unassigned Zone');
    totals.totalSlots += 1;
    zone.totalSlots += 1;

    const statusField = STATUS_FIELDS[slot.status];
    if (statusField) {
      totals[statusField] += 1;
      zone[statusField] += 1;
    }

    if (includeSlots) zone.slots.push(slot);
  }

  return {
    ...totals,
    zones,
    ...(includeSlots ? { slots } : {})
  };
};

module.exports = getSlotAvailability;
