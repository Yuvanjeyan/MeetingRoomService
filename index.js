require('dotenv').config();
const app = require('./app');
const connectDB = require('./config/db');
const roomService = require('./services/roomService');
const PORT = process.env.PORT || 3000;

const startServer = async () => {
  await connectDB();
  await roomService.backfillMissingRoomNumbers();
  app.listen(PORT, () => {
    console.log(`Meeting Room Booking API listening on http://localhost:${PORT}`);
  });
};

startServer().catch(error => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
