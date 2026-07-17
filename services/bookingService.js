const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Idempotency = require('../models/Idempotency');
const roomService = require('./roomService');

const createError = (message, status = 400, name = 'ValidationError') => {
  const error = new Error(message);
  error.status = status;
  error.name = name;
  return error;
};

const parseDateTime = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const toLocalIsoString = date => {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const isWeekend = date => {
  const day = date.getDay();
  return day === 0 || day === 6;
};

const isWithinBusinessHours = date => {
  const hour = date.getHours();
  const minute = date.getMinutes();
  if (isWeekend(date)) return false;
  if (hour < 8) return false;
  if (hour > 20) return false;
  if (hour === 20 && minute > 0) return false;
  return true;
};

const isBookingDurationValid = (start, end) => {
  const minutes = (end - start) / 60000;
  return minutes >= 15 && minutes <= 240;
};

const normalizeEmail = email => (typeof email === 'string' ? email.trim().toLowerCase() : '');

const formatBooking = booking => ({
  id: booking._id.toString(),
  roomId: booking.roomId.toString(),
  title: booking.title,
  organizerEmail: booking.organizerEmail,
  status: booking.status,
  startTime: toLocalIsoString(new Date(booking.startTime)),
  endTime: toLocalIsoString(new Date(booking.endTime))
});

const listBookings = async ({ roomId, from, to, limit, offset }) => {
  const query = {};

  if (roomId !== undefined) {
    if (!mongoose.Types.ObjectId.isValid(roomId)) {
      throw createError('roomId must be a valid MongoDB ObjectId');
    }
    query.roomId = roomId;
  }

  const fromDate = from ? parseDateTime(from) : null;
  const toDate = to ? parseDateTime(to) : null;

  if (from && !fromDate) {
    throw createError('from must be a valid ISO-8601 datetime string');
  }

  if (to && !toDate) {
    throw createError('to must be a valid ISO-8601 datetime string');
  }

  if (fromDate) {
    query.endTime = { $gt: fromDate };
  }

  if (toDate) {
    query.startTime = { $lt: toDate };
  }

  const total = await Booking.countDocuments(query);
  const normalizedLimit = Number.isInteger(Number(limit)) ? Number(limit) : total;
  const normalizedOffset = Number.isInteger(Number(offset)) ? Number(offset) : 0;

  const items = await Booking.find(query)
    .sort('startTime')
    .skip(normalizedOffset)
    .limit(normalizedLimit)
    .lean();

  return {
    items: items.map(doc => {
      const obj = { ...doc, id: doc._id.toString(), roomId: doc.roomId.toString(), startTime: toLocalIsoString(new Date(doc.startTime)), endTime: toLocalIsoString(new Date(doc.endTime)) };
      delete obj._id;
      return obj;
    }),
    total,
    limit: normalizedLimit,
    offset: normalizedOffset
  };
};

const findBookingById = async id => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  const booking = await Booking.findById(id);
  return booking ? JSON.parse(JSON.stringify(booking.toJSON ? booking.toJSON() : booking)) : null;
};

const createBooking = async ({ roomId, title, organizerEmail, startTime, endTime, idempotencyKey }) => {
  if (!roomId || !title || !organizerEmail || !startTime || !endTime) {
    throw createError('roomId, title, organizerEmail, startTime, and endTime are required');
  }

  const normalizedEmail = normalizeEmail(organizerEmail);
  if (!normalizedEmail) {
    throw createError('organizerEmail is required and must be a non-empty string');
  }

  if (idempotencyKey) {
    const existingRecord = await Idempotency.findOne({
      idempotencyKey,
      organizerEmail: normalizedEmail
    }).populate('bookingId');

    if (existingRecord) {
      return formatBooking(existingRecord.bookingId.toObject());
    }
  }

  const room = await roomService.findRoomById(roomId);
  if (!room) {
    throw createError('Room not found', 404, 'NotFoundError');
  }

  const start = parseDateTime(startTime);
  const end = parseDateTime(endTime);
  if (!start || !end) {
    throw createError('startTime and endTime must be valid ISO-8601 datetime strings');
  }

  if (start >= end) {
    throw createError('startTime must be before endTime');
  }

  if (!isBookingDurationValid(start, end)) {
    throw createError('Booking duration must be between 15 minutes and 4 hours');
  }

  if (!isWithinBusinessHours(start) || !isWithinBusinessHours(end)) {
    throw createError('Bookings are only allowed Monday through Friday from 08:00 to 20:00 local time');
  }

  const overlap = await Booking.exists({
    roomId: room._id,
    status: 'confirmed',
    $nor: [
      { endTime: { $lte: start } },
      { startTime: { $gte: end } }
    ]
  });

  if (overlap) {
    throw createError('Booking overlaps with an existing confirmed booking for this room', 409, 'ConflictError');
  }

  const booking = await Booking.create({
    roomId: room._id,
    title,
    organizerEmail: normalizedEmail,
    startTime: start,
    endTime: end,
    status: 'confirmed'
  });

  if (idempotencyKey) {
    await Idempotency.create({
      idempotencyKey,
      organizerEmail: normalizedEmail,
      bookingId: booking._id
    });
  }

  return JSON.parse(JSON.stringify(booking.toJSON ? booking.toJSON() : booking));
};

const cancelBooking = async id => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createError('Booking not found', 404, 'NotFoundError');
  }

  const booking = await Booking.findById(id);
  if (!booking) {
    throw createError('Booking not found', 404, 'NotFoundError');
  }

  // If already cancelled, return the cancelled booking (no-op)
  if (booking.status === 'cancelled') {
    return JSON.parse(JSON.stringify(booking.toJSON ? booking.toJSON() : booking));
  }

  // Enforce 1-hour-before-start cancellation window
  const now = new Date();
  const cutoff = new Date(new Date(booking.startTime).getTime() - 60 * 60 * 1000);
  if (now > cutoff) {
    throw createError('Cancellation window closed: bookings can only be cancelled up to 1 hour before startTime', 400, 'ValidationError');
  }

  booking.status = 'cancelled';
  await booking.save();
  return JSON.parse(JSON.stringify(booking.toJSON ? booking.toJSON() : booking));
};

const mergeIntervals = intervals => {
  if (!intervals.length) return [];
  const sorted = intervals.slice().sort((a, b) => a.start - b.start);
  const merged = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      last.end = new Date(Math.max(last.end.getTime(), current.end.getTime()));
    } else {
      merged.push(current);
    }
  }

  return merged;
};

const calculateUtilization = async ({ roomId, from, to }) => {
  if (!roomId || !from || !to) {
    throw createError('roomId, from, and to are required');
  }

  const room = await roomService.findRoomById(roomId);
  if (!room) {
    throw createError('Room not found', 404, 'NotFoundError');
  }

  const fromDate = parseDateTime(from);
  const toDate = parseDateTime(to);
  if (!fromDate || !toDate) {
    throw createError('from and to must be valid ISO-8601 datetime strings');
  }

  if (fromDate >= toDate) {
    throw createError('from must be before to');
  }

  const bookings = await Booking.find({
    roomId: room._id,
    status: 'confirmed',
    endTime: { $gt: fromDate },
    startTime: { $lt: toDate }
  }).sort('startTime').lean();

  const intervals = bookings.map(b => ({
    start: new Date(Math.max(b.startTime.getTime(), fromDate.getTime())),
    end: new Date(Math.min(b.endTime.getTime(), toDate.getTime()))
  }));

  const merged = mergeIntervals(intervals);
  const bookedMinutes = merged.reduce((sum, interval) => sum + ((interval.end - interval.start) / 60000), 0);
  const totalMinutes = (toDate - fromDate) / 60000;

  return {
    roomId: room._id.toString(),
    from: toLocalIsoString(fromDate),
    to: toLocalIsoString(toDate),
    totalMinutes,
    bookedMinutes,
    utilization: totalMinutes > 0 ? Number(((bookedMinutes / totalMinutes) * 100).toFixed(2)) : 0
  };
};

module.exports = {
  listBookings,
  findBookingById,
  createBooking,
  cancelBooking,
  calculateUtilization
};
