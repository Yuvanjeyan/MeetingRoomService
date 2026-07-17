const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const bookingService = require('../services/bookingService');
const { startTestDB, stopTestDB, clearTestDB } = require('./test-utils');

const toLocalIsoString = date => {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const nextBusinessDayAt = (hour, minute = 0) => {
  const date = new Date();
  date.setSeconds(0, 0);
  date.setMilliseconds(0);
  date.setDate(date.getDate() + 1);
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1);
  }
  date.setHours(hour, minute, 0, 0);
  if (date <= new Date()) {
    date.setDate(date.getDate() + 1);
    while (date.getDay() === 0 || date.getDay() === 6) {
      date.setDate(date.getDate() + 1);
    }
    date.setHours(hour, minute, 0, 0);
  }
  return date;
};

const futureBusinessTime = minutesFromNow => {
  const now = new Date();
  const target = new Date(Date.now() + minutesFromNow * 60000);
  const hour = target.getHours();
  const minute = target.getMinutes();

  if (hour >= 8 && hour < 20 && target.getDay() !== 0 && target.getDay() !== 6) {
    return target;
  }

  return nextBusinessDayAt(10, 0);
};

const freezeTime = async (fixedNow, callback) => {
  const RealDate = Date;
  global.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        return new RealDate(fixedNow);
      }
      return new RealDate(...args);
    }

    static now() {
      return fixedNow.getTime();
    }

    static parse(value) {
      return RealDate.parse(value);
    }

    static UTC(...args) {
      return RealDate.UTC(...args);
    }
  };

  try {
    return await callback();
  } finally {
    global.Date = RealDate;
  }
};

const createRoom = async () => {
  return Room.create({
    name: 'Test Room',
    capacity: 4,
    floor: 1,
    amenities: ['TV'],
    roomNumber: 1
  });
};

test.before(async () => {
  await startTestDB();
});

test.after(async () => {
  await stopTestDB();
});

test.beforeEach(async () => {
  await clearTestDB();
});

test('rejects bookings shorter than 15 minutes', async () => {
  const room = await createRoom();
  const start = nextBusinessDayAt(10, 0);
  const end = new Date(start.getTime() + 10 * 60000);

  await assert.rejects(
    bookingService.createBooking({
      roomId: room.roomNumber,
      title: 'Short Meeting',
      organizerEmail: 'test@example.com',
      startTime: toLocalIsoString(start),
      endTime: toLocalIsoString(end)
    }),
    err => err.message.includes('Booking duration must be between 15 minutes and 4 hours')
  );
});

test('rejects bookings longer than 4 hours', async () => {
  const room = await createRoom();
  const start = nextBusinessDayAt(9, 0);
  const end = new Date(start.getTime() + 5 * 60 * 60000);

  await assert.rejects(
    bookingService.createBooking({
      roomId: room.roomNumber,
      title: 'Long Meeting',
      organizerEmail: 'test@example.com',
      startTime: toLocalIsoString(start),
      endTime: toLocalIsoString(end)
    }),
    err => err.message.includes('Booking duration must be between 15 minutes and 4 hours')
  );
});

test('rejects bookings outside business hours', async () => {
  const room = await createRoom();
  const start = nextBusinessDayAt(7, 0);
  const end = new Date(start.getTime() + 60 * 60000);

  await assert.rejects(
    bookingService.createBooking({
      roomId: room.roomNumber,
      title: 'Early Meeting',
      organizerEmail: 'test@example.com',
      startTime: toLocalIsoString(start),
      endTime: toLocalIsoString(end)
    }),
    err => err.message.includes('Bookings are only allowed Monday through Friday from 08:00 to 20:00 local time')
  );
});

test('rejects overlapping confirmed bookings', async () => {
  const room = await createRoom();
  const start = nextBusinessDayAt(10, 0);
  const end = new Date(start.getTime() + 60 * 60000);

  await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'First Meeting',
    organizerEmail: 'test@example.com',
    startTime: toLocalIsoString(start),
    endTime: toLocalIsoString(end)
  });

  const overlappingStart = new Date(start.getTime() + 30 * 60000);
  const overlappingEnd = new Date(overlappingStart.getTime() + 60 * 60000);

  await assert.rejects(
    bookingService.createBooking({
      roomId: room.roomNumber,
      title: 'Overlap Meeting',
      organizerEmail: 'test2@example.com',
      startTime: toLocalIsoString(overlappingStart),
      endTime: toLocalIsoString(overlappingEnd)
    }),
    err => err.status === 409 && err.message.includes('overlaps with an existing confirmed booking')
  );
});

test('allows new bookings when overlapping booking was cancelled', async () => {
  const room = await createRoom();
  const start = nextBusinessDayAt(11, 0);
  const end = new Date(start.getTime() + 60 * 60000);

  const booking = await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Cancellable Meeting',
    organizerEmail: 'test@example.com',
    startTime: toLocalIsoString(start),
    endTime: toLocalIsoString(end)
  });

  await bookingService.cancelBooking(booking._id || booking.id);

  const overlappingStart = new Date(start.getTime() + 15 * 60000);
  const overlappingEnd = new Date(overlappingStart.getTime() + 60 * 60000);

  const secondBooking = await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Follow-up Meeting',
    organizerEmail: 'test2@example.com',
    startTime: toLocalIsoString(overlappingStart),
    endTime: toLocalIsoString(overlappingEnd)
  });

  assert.strictEqual(secondBooking.status, 'confirmed');
});

test('is idempotent when the same key is reused', async () => {
  const room = await createRoom();
  const start = nextBusinessDayAt(12, 0);
  const end = new Date(start.getTime() + 60 * 60000);

  const payload = {
    roomId: room.roomNumber,
    title: 'Idempotent Meeting',
    organizerEmail: 'test@example.com',
    startTime: toLocalIsoString(start),
    endTime: toLocalIsoString(end),
    idempotencyKey: 'unique-key-123'
  };

  const firstBooking = await bookingService.createBooking(payload);
  const secondBooking = await bookingService.createBooking(payload);

  assert.strictEqual(firstBooking.id, secondBooking.id);

  const count = await Booking.countDocuments({ roomId: room._id });
  assert.strictEqual(count, 1);
});

test('enforces cancellation cutoff rule', async () => {
  const room = await createRoom();
  const start = futureBusinessTime(120);
  const end = new Date(start.getTime() + 60 * 60000);

  const booking = await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Cancelable Meeting',
    organizerEmail: 'test@example.com',
    startTime: toLocalIsoString(start),
    endTime: toLocalIsoString(end)
  });

  const cancelled = await bookingService.cancelBooking(booking._id || booking.id);
  assert.strictEqual(cancelled.status, 'cancelled');

  const lateNow = nextBusinessDayAt(10, 0);
  const lateStart = new Date(lateNow.getTime() + 30 * 60000);
  const lateEnd = new Date(lateStart.getTime() + 60 * 60000);

  const lateBooking = await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Late Cancel Meeting',
    organizerEmail: 'test2@example.com',
    startTime: toLocalIsoString(lateStart),
    endTime: toLocalIsoString(lateEnd)
  });

  let actualError;
  try {
    await freezeTime(lateNow, () => bookingService.cancelBooking(lateBooking._id || lateBooking.id));
  } catch (err) {
    actualError = err;
  }

  assert.ok(actualError, 'Expected cancellation to fail within the cutoff window');
  assert.strictEqual(actualError.message, 'Cancellation window closed: bookings can only be cancelled up to 1 hour before startTime');
});

test('calculates utilization with edge overlaps', async () => {
  const room = await createRoom();
  const startA = nextBusinessDayAt(9, 0);
  const endA = new Date(startA.getTime() + 60 * 60000);
  const startB = new Date(endA.getTime());
  const endB = new Date(startB.getTime() + 30 * 60000);
  const startC = new Date(endB.getTime());
  const endC = new Date(startC.getTime() + 30 * 60000);

  await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Meeting A',
    organizerEmail: 'test@example.com',
    startTime: toLocalIsoString(startA),
    endTime: toLocalIsoString(endA)
  });

  await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Meeting B',
    organizerEmail: 'test2@example.com',
    startTime: toLocalIsoString(startB),
    endTime: toLocalIsoString(endB)
  });

  await bookingService.createBooking({
    roomId: room.roomNumber,
    title: 'Meeting C',
    organizerEmail: 'test3@example.com',
    startTime: toLocalIsoString(startC),
    endTime: toLocalIsoString(endC)
  });

  const report = await bookingService.calculateUtilization({
    roomId: room.roomNumber,
    from: toLocalIsoString(startA),
    to: toLocalIsoString(endC)
  });

  assert.strictEqual(report.totalMinutes, 120);
  assert.strictEqual(report.bookedMinutes, 120);
  assert.strictEqual(report.utilization, 100.0);
});
