const db = require('../config/db');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const lineService = require('../services/lineService');
const ticketImageDir = path.join(__dirname, '..', 'uploads', 'tickets');

// ==========================================
// 1. สร้างการจอง (จ่ายเงินจริง - บันทึก paid)
// ==========================================
exports.createBooking = async (req, res) => {
  const { 
    userId, 
    user_id, 
    tripId, 
    scheduleId, 
    seatNumber, 
    totalPrice, 
    amount, 
    paymentMethod 
  } = req.body;

  const finalUserId = user_id || userId; 
  const targetTripId = tripId || scheduleId;
  const price = totalPrice || amount || 0;

  if (!finalUserId) {
    return res.status(400).json({
      success: false,
      message: 'ไม่พบข้อมูลผู้ใช้งาน (user_id) กรุณาเข้าสู่ระบบใหม่อีกครั้ง'
    });
  }

  if (!targetTripId) {
    return res.status(400).json({
      success: false,
      message: 'ไม่พบข้อมูลเที่ยวรถ (trip_id / schedule_id)'
    });
  }

  if (!seatNumber || (Array.isArray(seatNumber) && seatNumber.length === 0)) {
    return res.status(400).json({
      success: false,
      message: 'กรุณาระบุตำแหน่งที่นั่ง (seat_number)'
    });
  }

  // รองรับทั้ง array และ string (comma-separated)
  let seatSeatsArray;
  if (Array.isArray(seatNumber)) {
    seatSeatsArray = seatNumber.map(String);
  } else {
    seatSeatsArray = String(seatNumber).split(',').map(s => s.trim()).filter(Boolean);
  }

  try {
    await db.query('BEGIN');

    // ตรวจสอบที่นั่งซ้ำ (ยกเว้น pending ของตัวเอง)
    const check = await db.query(
      `SELECT seat_number, user_id, status FROM bookings 
       WHERE trip_id = $1 
         AND status IN ('paid', 'reserved', 'booked')`,
      [targetTripId]
    );

    const occupiedSeats = new Set();
    check.rows.forEach(row => {
      if (row.seat_number) {
        row.seat_number.split(',').forEach(s => occupiedSeats.add(s.trim()));
      }
    });

    const conflictSeats = seatSeatsArray.filter(s => occupiedSeats.has(s));
    if (conflictSeats.length > 0) {
      await db.query('ROLLBACK');
      return res.status(400).json({ 
        success: false, 
        message: `ขออภัย ที่นั่งหมายเลข [${conflictSeats.join(', ')}] มีผู้โดยสารท่านอื่นจองไปแล้ว กรุณาเลือกที่นั่งใหม่` 
      });
    }

    // ลบรายการ pending ของตัวเองทั้งหมดสำหรับเที่ยวนี้ก่อน
    await db.query(
      `DELETE FROM bookings 
       WHERE user_id = $1 AND trip_id = $2 AND status = 'pending'`,
      [finalUserId, targetTripId]
    );

    // สร้าง booking code ใหม่
    const bookingCode = `BK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    // บันทึกทุกที่นั่งในรายการจองเดียว (join ด้วย comma)
    const finalSeatStr = seatSeatsArray.join(',');

    const bookingRes = await db.query(
      `INSERT INTO bookings (user_id, trip_id, booking_code, seat_number, total_price, status, payment_method, created_at) 
       VALUES ($1, $2, $3, $4, $5, 'paid', $6, NOW()) 
       RETURNING id, booking_code`,
      [finalUserId, targetTripId, bookingCode, finalSeatStr, price, paymentMethod || 'PromptPay']
    );

    await db.query('COMMIT');

    // ส่งตั๋วเข้า LINE ของผู้ใช้ที่ผูกบัญชีไว้โดยอัตโนมัติ
    // การส่ง LINE ล้มเหลวจะไม่ทำให้การจองที่บันทึกสำเร็จแล้วถูกยกเลิก
    let lineSent = false;
    try {
      const lineBooking = await db.query(
        `SELECT u.line_user_id,
                b.booking_code, b.seat_number, b.total_price,
                s.departure_date, s.departure_time, s.arrival_time,
                r.start_location AS origin, r.end_location AS destination
         FROM bookings b
         JOIN users u ON u.id = b.user_id
         JOIN schedules s ON s.id = b.trip_id
         JOIN routes r ON r.id = s.route_id
         WHERE b.id = $1`,
        [bookingRes.rows[0].id]
      );

      const ticket = lineBooking.rows[0];
      if (ticket?.line_user_id) {
        const lineResult = await lineService.pushMessage(
          ticket.line_user_id,
          [
            '🎫 ยืนยันการจองตั๋ว Bus Joy',
            `รหัสการจอง: ${ticket.booking_code}`,
            `เส้นทาง: ${ticket.origin} → ${ticket.destination}`,
            `วันที่: ${ticket.departure_date}`,
            `เวลา: ${String(ticket.departure_time || '').slice(0, 5)} - ${String(ticket.arrival_time || '').slice(0, 5)} น.`,
            `ที่นั่ง: ${ticket.seat_number || '-'}`,
            `ราคา: ฿${Number(ticket.total_price || 0).toLocaleString()}`,
            '',
            'สามารถดูรายละเอียดและ QR ตั๋วได้ที่หน้า ตั๋วของฉัน ในระบบ Bus Joy',
          ].join('\n')
        );
        lineSent = !!lineResult.sent;
      }
    } catch (lineError) {
      console.error('LINE ticket notification error:', lineError.message);
    }

    return res.status(201).json({ 
      success: true, 
      message: 'สร้างรายการจองสำเร็จ',
      booking: bookingRes.rows[0],
      lineSent
    });
  } catch (err) {
    await db.query('ROLLBACK');
    console.error("Error in createBooking:", err);
    return res.status(500).json({ 
      success: false, 
      message: 'เกิดข้อผิดพลาดในการสร้างรายการจอง', 
      error: err.message 
    });
  }
};

// ==========================================
// 2. ดึงรายการที่นั่งของเที่ยวรถ
// ==========================================
exports.getTripSeats = async (req, res) => {
  const { tripId } = req.params;

  try {
    const result = await db.query(
      `SELECT seat_number
       FROM bookings
       WHERE trip_id = $1
         AND status IN ('pending', 'paid', 'reserved', 'booked')`,
      [tripId]
    );

    const bookedSeats = new Set();
    result.rows.forEach(r => {
      if (r.seat_number) {
        String(r.seat_number).split(',').forEach(seat => {
          bookedSeats.add(seat.trim());
        });
      }
    });
    const seats = [];
    const cols = ["A", "B", "C", "D"];

    for (let row = 1; row <= 8; row++) {
      for (let col = 0; col < 4; col++) {
        const id = cols[col] + row;
        seats.push({
          id,
          row,
          col: col + 1,
          status: bookedSeats.has(id) ? "booked" : "available"
        });
      }
    }

    res.json(seats);

  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

// ==========================================
// 3. ดึงรายละเอียดการจองด้วย Booking Code
// ==========================================
exports.getBookingByCode = async (req, res) => {
  const { bookingCode } = req.params;

  try {
    const query = `
      SELECT 
        b.id,
        b.booking_code,
        b.trip_id,
        b.seat_number,
        b.total_price,
        b.status,
        b.payment_method,
        b.created_at,
        s.departure_date AS travel_date,
        s.departure_time,
        s.arrival_time,
        s.bus_type,
        r.start_location AS origin,
        r.end_location AS destination,
        COALESCE(u.full_name, u.username, u.email) AS passenger_name
      FROM bookings b
      JOIN schedules s ON b.trip_id = s.id
      JOIN routes r ON s.route_id = r.id
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.booking_code = $1
      LIMIT 1
    `;

    const result = await db.query(query, [bookingCode]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'ไม่พบข้อมูลการจองนี้ในระบบ'
      });
    }

    return res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error("Error in getBookingByCode:", err);
    return res.status(500).json({
      success: false,
      message: 'เกิดข้อผิดพลาดในการดึงข้อมูลการจอง',
      error: err.message
    });
  }
};

// รับภาพตั๋วจากหน้าคอนเฟิร์ม แล้วส่งภาพเข้า LINE อัตโนมัติ
exports.uploadTicketImage = async (req, res) => {
  const { bookingCode } = req.params;
  const dataUrl = req.body?.image;
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
    return res.status(400).json({ success: false, message: 'รูปภาพตั๋วไม่ถูกต้อง' });
  }
  try {
    const bookingResult = await db.query(
      `SELECT b.booking_code, u.line_user_id
       FROM bookings b JOIN users u ON u.id = b.user_id
       WHERE b.booking_code = $1 LIMIT 1`, [bookingCode]
    );
    const ticket = bookingResult.rows[0];
    if (!ticket) return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลการจองนี้' });
    fs.mkdirSync(ticketImageDir, { recursive: true });
    const fileName = `${ticket.booking_code}.png`;
    const filePath = path.join(ticketImageDir, fileName);
    const sentMarkerPath = `${filePath}.line-sent`;
    const imageUrlBase = process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`;
    const imageUrl = `${imageUrlBase.replace(/\/$/, '')}/uploads/tickets/${encodeURIComponent(fileName)}`;
    if (!fs.existsSync(filePath)) {
      const imageBuffer = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
      if (imageBuffer.length > 5 * 1024 * 1024) return res.status(413).json({ success: false, message: 'ไฟล์ภาพตั๋วมีขนาดใหญ่เกินไป' });
      fs.writeFileSync(filePath, imageBuffer);
    }
    if (fs.existsSync(sentMarkerPath)) return res.status(200).json({ success: true, imageUrl, lineSent: false, alreadyUploaded: true });
    let lineSent = false;
    if (ticket.line_user_id) {
      const result = await lineService.pushImage(ticket.line_user_id, imageUrl, imageUrl);
      lineSent = !!result.sent;
      if (lineSent) fs.writeFileSync(sentMarkerPath, new Date().toISOString());
    }
    return res.status(201).json({ success: true, imageUrl, lineSent });
  } catch (error) {
    console.error('Ticket image upload error:', error.message);
    return res.status(500).json({ success: false, message: 'ไม่สามารถส่งภาพตั๋วเข้า LINE ได้' });
  }
};

// ==========================================
// 5. พนักงานยืนยันผู้โดยสารลงรถและคืนที่นั่ง
// ==========================================
exports.completeBooking = async (req, res) => {
  const { id } = req.params;

  try {
    const result = await db.query(
      `UPDATE bookings
       SET status = 'completed', held_until = NULL, held_by = NULL
       WHERE id = $1 AND status IN ('paid', 'confirmed', 'reserved', 'booked')
       RETURNING id, booking_code, trip_id, seat_number, status`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'ไม่พบรายการจองที่ยังใช้งานอยู่ หรือรายการนี้คืนที่นั่งแล้ว'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'คืนที่นั่งเรียบร้อยแล้ว',
      booking: result.rows[0]
    });
  } catch (err) {
    console.error('Error in completeBooking:', err);
    return res.status(500).json({
      success: false,
      message: 'เกิดข้อผิดพลาดในการคืนที่นั่ง',
      error: err.message
    });
  }
};

// ==========================================
// 4. ยกเลิกการจอง
// ==========================================
exports.cancelBooking = async (req, res) => {
  const { id } = req.params;

  try {
    const result = await db.query(
      `UPDATE bookings 
       SET status = 'cancelled'
       WHERE id = $1 AND status IN ('paid', 'confirmed', 'pending', 'reserved')
       RETURNING id, booking_code, status`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'ไม่พบรายการจองนี้ หรืออาจถูกยกเลิกไปแล้ว'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'ยกเลิกการจองเรียบร้อยแล้ว',
      booking: result.rows[0]
    });
  } catch (err) {
    console.error("Error in cancelBooking:", err);
    return res.status(500).json({
      success: false,
      message: 'เกิดข้อผิดพลาดในการยกเลิกการจอง',
      error: err.message
    });
  }
};
