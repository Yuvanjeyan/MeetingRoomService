require('dotenv').config();
const express = require('express');
const roomRoutes = require('./routes/roomRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.use(express.json());

app.get('/', (req, res) => {
  res.json({ message: 'Meeting Room Booking API is running', version: '1.0.0' });
});

app.use('/rooms', roomRoutes);
app.use('/bookings', bookingRoutes);
app.use(errorHandler);

module.exports = app;
