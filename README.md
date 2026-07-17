# Meeting Room Booking Service

A simple Node.js Express backend for meeting room booking.

## Run the server

1. Ensure MongoDB is running locally.
2. Open a terminal in `backend`
3. Run `npm install` once to install dependencies.
4. Run `npm start`
5. The API will run at `http://localhost:3000`

> Note: the `meeting-room-booking` database is created automatically when the first room or booking is saved.

## Run tests

1. From the `backend` folder, install dependencies if needed:

```bash
npm install
```

2. Run the test suite:

```bash
npm test
```

The test suite covers booking rule validation, idempotency, cancellation cutoff behavior, conflict handling, and utilization calculation.


## Endpoints

- `GET /` - health check
- `GET /rooms` - list rooms
- `POST /rooms` - create a new room
- `GET /bookings` - list bookings
- `GET /bookings/:id` - get a booking by ID
- `POST /bookings` - create a new booking
- `DELETE /bookings/:id` - cancel a booking

## Request examples

### Create a room

POST http://localhost:3000/rooms

Body (JSON):

```json
{
  "name": "Ocean",
  "capacity": 10,
  "floor": 1,
  "amenities": ["Projector", "Whiteboard"]
}
```

### Create a booking

POST http://localhost:3000/bookings

Headers:

```http
Content-Type: application/json
Idempotency-Key: 1234567890
```

Body (JSON):

```json
{
  "roomId": "<room-id-from-create-room-response> or numeric roomNumber",
  "title": "Team Sync",
  "organizerEmail": "alex@example.com",
  "startTime": "2026-07-14T12:00:00",
  "endTime": "2026-07-14T16:00:00"
}
```

If you created a room with `roomNumber: 1`, you can also send:

```json
{
  "roomId": 1,
  "title": "Team Sync",
  "organizerEmail": "alex@example.com",
  "startTime": "2026-07-14T12:00:00",
  "endTime": "2026-07-14T16:00:00"
}
```

### Cancel a booking

DELETE http://localhost:3000/bookings/<booking-id>

POST http://localhost:3000/bookings/<booking-id>/cancel

Rules:

- A booking can only be cancelled up to 1 hour before its `startTime`.
- Attempting to cancel within the last hour returns HTTP 400 with a clear message.
- Cancelling an already-cancelled booking is a no-op and returns the existing cancelled booking.
- Cancelled bookings do NOT block creation of new bookings (only `confirmed` bookings block overlaps).

### Idempotency behavior

- If the same `Idempotency-Key` and `organizerEmail` are sent again, the server returns the same booking response instead of creating a duplicate booking.
- This is useful for retrying requests safely when the client is uncertain whether the first request succeeded.

> Use local ISO datetimes without `Z` when you want to enter the room’s local time directly. If you add `Z`, the server interprets the value as UTC then converts it to local time before validation.
