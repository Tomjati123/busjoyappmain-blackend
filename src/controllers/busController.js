const db = require('../config/db');

// 1. ค้นหาตารางเที่ยวรถ (คำนวณที่นั่งว่างคงเหลือจริงแบบยืดหยุ่น)
exports.searchSchedules = async (req, res) => {
  try {
    const { origin, destination, date, busType, sortBy } = req.query;

    let query = `
      SELECT 
        s.id,
        r.route_name,
        r.start_location AS origin,
        r.end_location AS destination,
        s.departure_date,
        s.departure_date AS travel_date,
        s.departure_time,
        s.arrival_time,
        s.price,
        s.bus_type,
        s.bus_id,
        s.bus_id AS bus_code,
        COALESCE(NULLIF(s.total_seats, 0), 32) AS total_seats,
        s.status,
        GREATEST(0, 
          COALESCE(NULLIF(s.total_seats, 0), 32) - 
          COALESCE(
            (
              SELECT SUM(
                CASE 
                  WHEN b.seat_number IS NOT NULL AND b.seat_number != '' THEN
                    ARRAY_LENGTH(STRING_TO_ARRAY(b.seat_number, ','), 1)
                  ELSE 1
                END
              )
              FROM bookings b
              WHERE b.trip_id = s.id
                AND (
                  b.status IN ('paid', 'reserved', 'confirmed', 'booked', 'ยืนยันแล้ว')
                  OR (b.status = 'pending' AND (b.held_until IS NULL OR b.held_until > NOW()))
                )
            ), 
            0
          )
        ) AS available_seats
      FROM schedules s
      JOIN routes r ON s.route_id = r.id
      WHERE 1=1
    `;

    const params = [];
    let paramIndex = 1;

    if (origin && origin.trim() !== '') {
      query += ` AND LOWER(r.start_location) LIKE LOWER($${paramIndex++})`;
      params.push(`%${origin.trim()}%`);
    }
    if (destination && destination.trim() !== '') {
      query += ` AND LOWER(r.end_location) LIKE LOWER($${paramIndex++})`;
      params.push(`%${destination.trim()}%`);
    }
    if (date && date.trim() !== '') {
      query += ` AND s.departure_date = $${paramIndex++}`;
      params.push(date.trim());
    }
    if (busType && busType !== 'all') {
      query += ` AND s.bus_type = $${paramIndex++}`;
      params.push(busType);
    }

    if (sortBy === 'price_asc') {
      query += ` ORDER BY s.price ASC, s.departure_time ASC `;
    } else if (sortBy === 'price_desc') {
      query += ` ORDER BY s.price DESC, s.departure_time ASC `;
    } else if (sortBy === 'seats_desc') {
      query += ` ORDER BY available_seats DESC, s.departure_time ASC `;
    } else {
      query += ` ORDER BY s.departure_date ASC, s.departure_time ASC `;
    }

    query += ` LIMIT 100 `;

    const result = await db.query(query, params);
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error("Error in searchSchedules:", err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถดึงข้อมูลเที่ยวรถได้', error: err.message });
  }
};

// 2. เที่ยวรถยอดนิยม
exports.getPopularTrips = async (req, res) => {
  try {
    const query = `
      SELECT 
        s.id,
        r.route_name,
        r.start_location AS origin,
        r.end_location AS destination,
        s.departure_date,
        s.departure_date AS travel_date,
        s.departure_time,
        s.arrival_time,
        s.price,
        s.bus_type,
        s.bus_id,
        s.bus_id AS bus_code,
        COALESCE(NULLIF(s.total_seats, 0), 32) AS total_seats,
        s.status,
        GREATEST(0, 
          COALESCE(NULLIF(s.total_seats, 0), 32) - 
          COALESCE(
            (
              SELECT SUM(
                CASE 
                  WHEN b.seat_number IS NOT NULL AND b.seat_number != '' THEN
                    ARRAY_LENGTH(STRING_TO_ARRAY(b.seat_number, ','), 1)
                  ELSE 1
                END
              )
              FROM bookings b
              WHERE b.trip_id = s.id
                AND (
                  b.status IN ('paid', 'reserved', 'confirmed', 'booked', 'ยืนยันแล้ว')
                  OR (b.status = 'pending' AND (b.held_until IS NULL OR b.held_until > NOW()))
                )
            ), 
            0
          )
        ) AS available_seats
      FROM schedules s
      JOIN routes r ON s.route_id = r.id
      ORDER BY s.id ASC
      LIMIT 4
    `;
    const result = await db.query(query);
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error("Error in getPopularTrips:", err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถดึงเที่ยวรถยอดนิยมได้', error: err.message });
  }
};

// 3. ดึงเที่ยวรถตาม ID
exports.getTripById = async (req, res) => {
  try {
    const { id } = req.params;

    if (isNaN(id) || !Number.isInteger(Number(id))) {
      return res.status(400).json({ success: false, message: 'รูปแบบ Trip ID ไม่ถูกต้อง' });
    }

    const query = `
      SELECT 
        s.id,
        r.route_name,
        r.start_location AS origin,
        r.end_location AS destination,
        s.departure_date,
        s.departure_date AS travel_date,
        s.departure_time,
        s.arrival_time,
        s.price,
        s.bus_type,
        s.bus_id,
        s.bus_id AS bus_code,
        COALESCE(NULLIF(s.total_seats, 0), 32) AS total_seats,
        s.status,
        GREATEST(0, 
          COALESCE(NULLIF(s.total_seats, 0), 32) - 
          COALESCE(
            (
              SELECT SUM(
                CASE 
                  WHEN b.seat_number IS NOT NULL AND b.seat_number != '' THEN
                    ARRAY_LENGTH(STRING_TO_ARRAY(b.seat_number, ','), 1)
                  ELSE 1
                END
              )
              FROM bookings b
              WHERE b.trip_id = s.id
                AND (
                  b.status IN ('paid', 'reserved', 'confirmed', 'booked', 'ยืนยันแล้ว')
                  OR (b.status = 'pending' AND (b.held_until IS NULL OR b.held_until > NOW()))
                )
            ), 
            0
          )
        ) AS available_seats
      FROM schedules s
      JOIN routes r ON s.route_id = r.id
      WHERE s.id = $1
    `;

    const result = await db.query(query, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบเที่ยวรถนี้' });
    }

    return res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error("Error in getTripById:", err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถดึงข้อมูลเที่ยวรถได้', error: err.message });
  }
};

// 4. ดึงผังที่นั่งพร้อมสถานะ (แก้ไขจุดบกพร่องเรื่องการตรวจสอบคำสั่ง NOW())
exports.getOccupiedSeats = async (req, res) => {
  try {
    const scheduleId = req.params.id || req.params.scheduleId;

    if (isNaN(scheduleId) || !Number.isInteger(Number(scheduleId))) {
      return res.status(400).json({ success: false, message: 'รูปแบบ Schedule ID ไม่ถูกต้อง' });
    }

    const scheduleRes = await db.query(`SELECT total_seats FROM schedules WHERE id = $1`, [scheduleId]);
    if (scheduleRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบเที่ยวรถนี้' });
    }

    const totalSeats = Number(scheduleRes.rows[0].total_seats) || 32;

    // ตรวจสอบความถูกต้องของตารางและการเปรียบเทียบเวลาล็อกชั่วคราว
    const bookedRes = await db.query(
      `SELECT seat_number FROM bookings 
       WHERE trip_id = $1 
         AND (status IN ('paid', 'reserved') OR (status = 'pending' AND (held_until IS NULL OR held_until > NOW())))`,
      [scheduleId]
    );

    const bookedSeatNumbers = new Set();
    bookedRes.rows.forEach(r => {
      if (r.seat_number) {
        String(r.seat_number).split(',').forEach(seat => {
          bookedSeatNumbers.add(seat.trim());
        });
      }
    });

    const seats = [];
    const cols = 4;
    const totalRows = Math.ceil(totalSeats / cols);

    let seatCounter = 1;
    for (let r = 1; r <= totalRows; r++) {
      const rowLabel = String.fromCharCode(64 + r);
      for (let c = 1; c <= cols; c++) {
        if (seatCounter > totalSeats) break;
        const seatId = `${rowLabel}${c}`;
        const isBooked = bookedSeatNumbers.has(seatId);

        seats.push({
          id: seatId,
          row: r,
          col: c,
          status: isBooked ? 'booked' : 'available'
        });
        seatCounter++;
      }
    }

    return res.status(200).json(seats);
  } catch (err) {
    console.error("Error in getOccupiedSeats:", err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถดึงข้อมูลที่นั่งได้', error: err.message });
  }
};

// 5. กั๊ก / สำรองที่นั่ง (ปรับปรุง: ล็อกเวลา 10 นาทีลงตาราง bookings จริง)
exports.reserveSeats = async (req, res) => {
  const scheduleId = req.params.id || req.params.scheduleId;
  const { seatIds } = req.body;
  const userId = req.user?.userId || req.user?.id || null; // ดึงจาก Middleware ตรวจสอบ Token ของคุณ (ถ้ามี)
  const HOLD_MINUTES = 10;

  if (!userId) {
    return res.status(401).json({ success: false, message: 'ไม่พบข้อมูลผู้ใช้งานในระบบ กรุณาเข้าสู่ระบบใหม่อีกครั้ง' });
  }

  if (isNaN(scheduleId) || !Number.isInteger(Number(scheduleId))) {
    return res.status(400).json({ success: false, message: 'รูปแบบ Schedule ID ไม่ถูกต้อง' });
  }

  if (!seatIds || !Array.isArray(seatIds) || seatIds.length === 0) {
    return res.status(400).json({ success: false, message: 'กรุณาระบุที่นั่งที่ต้องการจอง' });
  }

  try {
    await db.query('BEGIN');

    // 🔍 เช็คว่าที่นั่งคู่นี้ มีคนอื่นจองหรือล็อกค้างอยู่และยังไม่หมดเวลาหรือไม่
    const checkBookings = await db.query(
      `SELECT seat_number FROM bookings 
       WHERE trip_id = $1 
         AND (status IN ('paid', 'reserved') OR (status = 'pending' AND (held_until IS NULL OR held_until > NOW())))`,
      [scheduleId]
    );

    const occupiedSeats = new Set();
    checkBookings.rows.forEach(row => {
      if (row.seat_number) {
        row.seat_number.split(',').forEach(s => occupiedSeats.add(s.trim()));
      }
    });

    const conflictSeats = seatIds.map(String).filter(s => occupiedSeats.has(s));

    if (conflictSeats.length > 0) {
      await db.query('ROLLBACK');
      return res.status(400).json({ 
        success: false, 
        message: `ขออภัย ที่นั่งหมายเลข [${conflictSeats.join(', ')}] มีผู้โดยสารท่านอื่นจองไปแล้วในระบบ กรุณาเลือกที่นั่งใหม่` 
      });
    }

    // 🔒 ทำการสร้างรายการจองชั่วคราว (สถานะ pending) พร้อมบวกเวลาหมดอายุไปอีก 10 นาที
    const crypto = require('crypto');
    for (const seatId of seatIds) {
      const bookingCode = `TEMP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      await db.query(
        `INSERT INTO bookings (user_id, trip_id, booking_code, seat_number, status, total_price, held_by, held_until, created_at)
         VALUES ($1, $2, $3, $4, 'pending', 0, $5, NOW() + INTERVAL '${HOLD_MINUTES} minutes', NOW())`,
        [userId, scheduleId, bookingCode, String(seatId), userId]
      );
    }

    const tripRes = await db.query(
      `SELECT s.*, r.start_location AS origin, r.end_location AS destination 
       FROM schedules s 
       JOIN routes r ON s.route_id = r.id 
       WHERE s.id = $1`, 
      [scheduleId]
    );

    await db.query('COMMIT');

    return res.status(200).json({
      success: true,
      message: `ล็อกที่นั่งสำเร็จเรียบร้อยแล้ว กรุณาชำระเงินภายใน ${HOLD_MINUTES} นาที`,
      seatIds,
      trip: tripRes.rows[0]
    });
  } catch (err) {
    await db.query('ROLLBACK');
    console.error("Error in reserveSeats:", err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถสำรองที่นั่งได้', error: err.message });
  }
};

// 6. ยกเลิกการกั๊กที่นั่ง (พนักงานกดคืนสิทธิ์ / ปลดล็อก)
exports.releaseSeats = async (req, res) => {
  const scheduleId = req.params.id || req.params.scheduleId;
  const { seatIds } = req.body;

  if (isNaN(scheduleId) || !Number.isInteger(Number(scheduleId))) {
    return res.status(400).json({ success: false, message: 'รูปแบบ Schedule ID ไม่ถูกต้อง' });
  }

  if (!seatIds || !Array.isArray(seatIds) || seatIds.length === 0) {
    return res.status(400).json({ success: false, message: 'กรุณาระบุที่นั่งที่ต้องการยกเลิก' });
  }

  try {
    // อัปเดตตั๋วที่เป็น pending หรือ จองไว้ ให้กลายเป็น cancelled
    await db.query(
      `UPDATE bookings 
       SET status = 'cancelled', held_until = NULL, held_by = NULL
       WHERE trip_id = $1
         AND status IN ('pending', 'reserved', 'paid', 'confirmed', 'booked')
         AND EXISTS (
           SELECT 1
           FROM unnest(string_to_array(COALESCE(seat_number, ''), ',')) AS seat_value
           WHERE trim(seat_value) = ANY($2::text[])
         )`,
      [scheduleId, seatIds.map(String)]
    );

    return res.status(200).json({
      success: true,
      message: 'ยกเลิกการจองที่นั่งเรียบร้อยแล้ว'
    });
  } catch (err) {
    console.error("Error in releaseSeats:", err);
    return res.status(500).json({ success: false, message: 'ไม่สามารถยกเลิกที่นั่งได้', error: err.message });
  }
};
