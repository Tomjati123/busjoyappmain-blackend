const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');

// GET ผังที่นั่งของ trip
router.get('/trips/:tripId/seats', bookingController.getTripSeats);

// GET รายละเอียดการจองด้วย Booking Code
router.get('/:bookingCode', bookingController.getBookingByCode);

// POST สร้างการจองใหม่ (ชำระเงินจริง)
router.post('/', bookingController.createBooking);

// PATCH / POST ยกเลิกการจอง
router.patch('/:id/cancel', bookingController.cancelBooking);
router.post('/:id/cancel', bookingController.cancelBooking);

module.exports = router;
