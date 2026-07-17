const bookingService = require('../services/bookingService');

const listBookings = async (req, res, next) => {
  try {
    const result = await bookingService.listBookings({
      roomId: req.query.roomId,
      from: req.query.from,
      to: req.query.to,
      limit: req.query.limit,
      offset: req.query.offset
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
};

const getBookingById = async (req, res, next) => {
  try {
    const booking = await bookingService.findBookingById(req.params.id);
    if (!booking) {
      const err = new Error('Booking not found');
      err.status = 404;
      err.name = 'NotFoundError';
      throw err;
    }
    res.json(booking);
  } catch (error) {
    next(error);
  }
};

const createBooking = async (req, res, next) => {
  try {
    const booking = await bookingService.createBooking({
      ...req.body,
      idempotencyKey: req.header('Idempotency-Key')
    });
    res.status(201).json(booking);
  } catch (error) {
    next(error);
  }
};

const cancelBooking = async (req, res, next) => {
  try {
    const booking = await bookingService.cancelBooking(req.params.id);
    res.json(booking);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listBookings,
  getBookingById,
  createBooking,
  cancelBooking
};
