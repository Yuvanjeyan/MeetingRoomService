const mongoose = require("mongoose");

const idempotencySchema = new mongoose.Schema({

    idempotencyKey: {
        type: String,
        required: true
    },

    organizerEmail: {
        type: String,
        required: true
    },

    bookingId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Booking",
        required: true
    }

}, {
    timestamps: true
});

idempotencySchema.index(
    {
        idempotencyKey: 1,
        organizerEmail: 1
    },
    {
        unique: true
    }
);

module.exports = mongoose.model(
    "Idempotency",
    idempotencySchema
);