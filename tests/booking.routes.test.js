const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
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

test.before(async () => {
  await startTestDB();
});

test.after(async () => {
  await stopTestDB();
});

test.beforeEach(async () => {
  await clearTestDB();
});

test('POST /bookings happy path returns 201 confirmed booking', async () => {
  const roomResponse = await request(app)
    .post('/rooms')
    .send({
      name: 'Integration Room',
      capacity: 6,
      floor: 1,
      amenities: ['Whiteboard']
    })
    .expect(201);

  const bookingStart = nextBusinessDayAt(10, 0);
  const bookingEnd = new Date(bookingStart.getTime() + 60 * 60000);

  const bookingResponse = await request(app)
    .post('/bookings')
    .send({
      roomId: roomResponse.body.roomNumber,
      title: 'Integration Test',
      organizerEmail: 'integration@example.com',
      startTime: toLocalIsoString(bookingStart),
      endTime: toLocalIsoString(bookingEnd)
    })
    .expect(201);

  assert.strictEqual(bookingResponse.body.status, 'confirmed');
  assert.strictEqual(bookingResponse.body.organizerEmail, 'integration@example.com');
});

test('POST /bookings conflict case returns 409 for overlapping confirmed booking', async () => {
  const roomResponse = await request(app)
    .post('/rooms')
    .send({
      name: 'Conflict Room',
      capacity: 6,
      floor: 2,
      amenities: ['Projector']
    })
    .expect(201);

  const bookingStart = nextBusinessDayAt(11, 0);
  const bookingEnd = new Date(bookingStart.getTime() + 60 * 60000);

  await request(app)
    .post('/bookings')
    .send({
      roomId: roomResponse.body.roomNumber,
      title: 'First Booking',
      organizerEmail: 'first@example.com',
      startTime: toLocalIsoString(bookingStart),
      endTime: toLocalIsoString(bookingEnd)
    })
    .expect(201);

  const conflictStart = new Date(bookingStart.getTime() + 30 * 60000);
  const conflictEnd = new Date(conflictStart.getTime() + 60 * 60000);

  const conflictResponse = await request(app)
    .post('/bookings')
    .send({
      roomId: roomResponse.body.roomNumber,
      title: 'Conflict Booking',
      organizerEmail: 'second@example.com',
      startTime: toLocalIsoString(conflictStart),
      endTime: toLocalIsoString(conflictEnd)
    })
    .expect(409);

  assert.ok(conflictResponse.body.message.includes('overlaps with an existing confirmed booking'));
});
