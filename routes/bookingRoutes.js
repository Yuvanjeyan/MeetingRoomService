const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');

router.get('/', bookingController.listBookings);
router.get('/:id', bookingController.getBookingById);
router.post('/', bookingController.createBooking);
router.delete('/:id', bookingController.cancelBooking);
router.post('/:id/cancel', bookingController.cancelBooking);

module.exports = router;
