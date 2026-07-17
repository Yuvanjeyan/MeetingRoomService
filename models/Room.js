const mongoose = require("mongoose");

const roomSchema = new mongoose.Schema({

    name: {
        type: String,
        required: true,
        unique: true
    },

    roomNumber: {
        type: Number,
        required: true,
        unique: true,
        index: true,
        min: 1
    },

    capacity: {
        type: Number,
        required: true,
        min: 1
    },

    floor: {
        type: Number,
        required: true
    },

    amenities: [{
        type: String
    }]

}, {
    timestamps: true
});

module.exports = mongoose.model("Room", roomSchema);