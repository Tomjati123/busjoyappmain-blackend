const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');
const { verifyToken } = require('../middlewares/authMiddleware');

// GET ผังที่นั่งของ trip
router.get('/trips/:tripId/seats', bookingController.getTripSeats);

// GET รายละเอียดการจองด้วย Booking Code
router.get('/:bookingCode', bookingController.getBookingByCode);
router.post('/:bookingCode/ticket-image', bookingController.uploadTicketImage);

// POST สร้างการจองใหม่ (ชำระเงินจริง)
router.post('/', bookingController.createBooking);

// PATCH / POST ยกเลิกการจอง
router.patch('/:id/cancel', bookingController.cancelBooking);
router.post('/:id/cancel', bookingController.cancelBooking);

// พนักงานยืนยันขาลงและคืนที่นั่งให้เที่ยวรถ
router.patch('/:id/complete', verifyToken, (req, res, next) => {
  if (req.user?.role !== 'staff' && req.user?.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'เฉพาะพนักงานเท่านั้นที่สามารถคืนที่นั่งได้' });
  }
  next();
}, bookingController.completeBooking);
router.post('/:id/complete', verifyToken, (req, res, next) => {
  if (req.user?.role !== 'staff' && req.user?.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'เฉพาะพนักงานเท่านั้นที่สามารถคืนที่นั่งได้' });
  }
  next();
}, bookingController.completeBooking);

module.exports = router;
