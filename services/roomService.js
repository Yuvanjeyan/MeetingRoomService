const mongoose = require('mongoose');
const Room = require('../models/Room');

const createError = (message, status = 400, name = 'ValidationError') => {
  const error = new Error(message);
  error.status = status;
  error.name = name;
  return error;
};

const normalizeName = name => (typeof name === 'string' ? name.trim() : '');

const validateRoomPayload = ({ name, capacity, floor, amenities, roomNumber }) => {
  const validName = normalizeName(name);
  if (!validName) {
    throw createError('name is required and must be a non-empty string');
  }

  if (capacity === undefined || !Number.isInteger(capacity) || capacity < 1) {
    throw createError('capacity is required and must be an integer greater than or equal to 1');
  }

  if (floor === undefined || !Number.isInteger(floor)) {
    throw createError('floor is required and must be an integer');
  }

  if (!Array.isArray(amenities)) {
    throw createError('amenities is required and must be an array of strings');
  }

  if (amenities.some(item => typeof item !== 'string' || !item.trim())) {
    throw createError('amenities must contain only non-empty strings');
  }

  if (roomNumber !== undefined && (!Number.isInteger(roomNumber) || roomNumber < 1)) {
    throw createError('roomNumber must be a positive integer when provided');
  }
};

const getAllRooms = async () => {
  const rooms = await Room.find();
  return rooms.map(room => JSON.parse(JSON.stringify(room.toJSON ? room.toJSON() : room)));
};

const backfillMissingRoomNumbers = async () => {
  const existingRooms = await Room.find({ roomNumber: { $exists: true, $ne: null } })
    .sort({ roomNumber: 1 })
    .lean();

  const usedNumbers = new Set(existingRooms.map(room => room.roomNumber));
  const missingRooms = await Room.find({ $or: [ { roomNumber: { $exists: false } }, { roomNumber: null } ] })
    .sort({ _id: 1 });

  let nextNumber = 1;
  for (const room of missingRooms) {
    while (usedNumbers.has(nextNumber)) {
      nextNumber += 1;
    }

    usedNumbers.add(nextNumber);
    await Room.updateOne({ _id: room._id }, { roomNumber: nextNumber });
    nextNumber += 1;
  }
};

const findRoomById = async id => {
  const numericId = Number(id);
  if (!Number.isNaN(numericId) && String(numericId) === String(id) && Number.isInteger(numericId) && numericId > 0) {
    const room = await Room.findOne({ roomNumber: numericId });
    return room ? JSON.parse(JSON.stringify(room.toJSON ? room.toJSON() : room)) : null;
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }

  const room = await Room.findById(id);
  return room ? JSON.parse(JSON.stringify(room.toJSON ? room.toJSON() : room)) : null;
};

const createRoom = async ({ name, capacity, floor, amenities, roomNumber }) => {
  const validName = normalizeName(name);
  validateRoomPayload({ name: validName, capacity, floor, amenities, roomNumber });

  const duplicate = await Room.findOne({ name: validName }).collation({ locale: 'en', strength: 2 });
  if (duplicate) {
    throw createError('Room name already exists');
  }

  let assignedRoomNumber = roomNumber;
  if (assignedRoomNumber !== undefined) {
    const duplicateNumber = await Room.findOne({ roomNumber: assignedRoomNumber });
    if (duplicateNumber) {
      throw createError('roomNumber already exists');
    }
  } else {
    const count = await Room.countDocuments();
    assignedRoomNumber = count + 1;
  }

  const room = await Room.create({
    name: validName,
    capacity,
    floor,
    amenities,
    roomNumber: assignedRoomNumber
  });

  return JSON.parse(JSON.stringify(room.toJSON()));
};

module.exports = {
  getAllRooms,
  findRoomById,
  createRoom,
  backfillMissingRoomNumbers
};
