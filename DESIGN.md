# Design Summary

## Data model

- `Room`
  - `_id`: MongoDB ObjectId
  - `roomNumber`: numeric room identifier, unique and auto-assigned when missing
  - `name`: unique room name
  - `capacity`, `floor`, `amenities`

- `Booking`
  - `_id`: MongoDB ObjectId
  - `roomId`: reference to `Room` ObjectId
  - `title`, `organizerEmail`
  - `startTime`, `endTime`: stored as `Date`
  - `status`: `confirmed` or `cancelled`

- `Idempotency`
  - `idempotencyKey`
  - `organizerEmail`
  - `bookingId`: reference to a `Booking`
  - unique index on `(idempotencyKey, organizerEmail)`

## Overlap enforcement

- New bookings check for existing `confirmed` bookings on the same `roomId`.
- The query rejects any booking that is not fully before or after the requested interval:
  - A conflict exists if the existing booking does not satisfy
    `endTime <= requestedStart` or `startTime >= requestedEnd`.
- Only `confirmed` bookings are considered.
- Cancelled bookings are excluded and therefore do not block new booking creation.

## Error handling strategy

- Service methods throw structured `Error` objects with:
  - `message`
  - `status` (HTTP status code)
  - `name` (`ValidationError`, `NotFoundError`, `ConflictError`)
- The Express error middleware converts thrown errors into JSON responses.
- Validation errors return `400`.
- Not found errors return `404`.
- overlap conflicts return `409`.

## Idempotency implementation

- The booking service accepts an optional `Idempotency-Key` header.
- If the same `Idempotency-Key` and normalized `organizerEmail` are seen again,
  the existing `bookingId` is returned instead of creating a duplicate booking.
- The `Idempotency` collection has a unique index on `(idempotencyKey, organizerEmail)`
  to prevent duplicate idempotent records.

## Concurrency handling

- Booking creation uses a single MongoDB query to detect conflicting `confirmed` bookings before insertion.
- The actual booking insert is atomic, and the idempotency record is created after the booking.
- The unique index on `Idempotency` protects against duplicate retries with the same key.
- For stronger concurrency guarantees in high-load scenarios, a transaction or reservation index could be added,
  but the current design relies on MongoDB document-level atomic writes and the conflict detection query.

## Utilization calculation

- `calculateUtilization({ roomId, from, to })` returns:
  - `totalMinutes` = duration of the requested reporting window
  - `bookedMinutes` = sum of confirmed booking minutes within that window
  - `utilization` = `(bookedMinutes / totalMinutes) * 100`
- Bookings are clipped to the requested window before summing.
- Overlapping confirmed bookings are merged so shared time is only counted once.
- Assumptions:
  - Only `confirmed` bookings contribute to utilization.
  - Cancelled bookings are ignored.
  - The calculation uses local datetime values in the stored `Date` objects.
