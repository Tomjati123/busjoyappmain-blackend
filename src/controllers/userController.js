const db = require('../config/db');

// ==========================================
// Profile Management
// ==========================================

// GET /api/users/profile - ดึงข้อมูลโปรไฟล์ของตัวเอง (ใช้ JWT)
exports.getProfile = async (req, res) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const result = await db.query(
      `SELECT id,
              COALESCE(full_name, username) AS username,
              email,
              COALESCE(full_name, username) AS full_name,
              gender, address, age, picture_url, line_user_id, role
       FROM users WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลผู้ใช้' });
    }

    return res.status(200).json({ success: true, user: result.rows[0] });
  } catch (err) {
    console.error('getProfile error:', err);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์', error: err.message });
  }
};

// PUT /api/users/profile - อัปเดตโปรไฟล์
exports.updateProfile = async (req, res) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { full_name, email, gender, address, age, picture_url } = req.body;

    const result = await db.query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           email = COALESCE($2, email),
           gender = COALESCE($3, gender),
           address = COALESCE($4, address),
           age = COALESCE($5, age),
           picture_url = COALESCE($6, picture_url)
       WHERE id = $7
       RETURNING id,
                 COALESCE(full_name, username) AS username,
                 email,
                 COALESCE(full_name, username) AS full_name,
                 gender, address, age, picture_url, line_user_id, role`,
      [full_name, email, gender, address, age, picture_url, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบผู้ใช้งาน' });
    }

    return res.status(200).json({ success: true, message: 'อัปเดตโปรไฟล์สำเร็จ', user: result.rows[0] });
  } catch (err) {
    console.error('updateProfile error:', err);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์', error: err.message });
  }
};

// POST /api/users/profile/link-line - บันทึก LINE User ID ลง DB
exports.linkLine = async (req, res) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { line_user_id, picture_url } = req.body;
    if (!line_user_id) {
      return res.status(400).json({ success: false, message: 'กรุณาส่ง line_user_id' });
    }

    // ตรวจสอบว่า LINE ID ถูกใช้โดย user อื่นแล้วหรือไม่
    const existing = await db.query(
      `SELECT id FROM users WHERE line_user_id = $1 AND id != $2`,
      [line_user_id, userId]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ success: false, message: 'LINE ID นี้ถูกผูกกับบัญชีอื่นแล้ว' });
    }

    // Update LINE ID (และรูปจาก LINE ถ้ายังไม่มีรูปเดิม)
    const result = await db.query(
      `UPDATE users
       SET line_user_id = $1,
           picture_url = CASE
             WHEN (picture_url IS NULL OR picture_url = '') AND $2::text IS NOT NULL THEN $2::text
             ELSE picture_url
           END
       WHERE id = $3
       RETURNING id,
                 COALESCE(full_name, username) AS username,
                 email,
                 COALESCE(full_name, username) AS full_name,
                 gender, address, age, picture_url, line_user_id, role`,
      [line_user_id, picture_url || null, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'ไม่พบผู้ใช้งาน' });
    }

    console.log(`✅ LINE linked: userId=${userId} -> lineUserId=${line_user_id}`);
    return res.status(200).json({ success: true, message: 'เชื่อมต่อ LINE สำเร็จ', user: result.rows[0] });
  } catch (err) {
    console.error('linkLine error:', err);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์', error: err.message });
  }
};


// ดึงรายการจองของผู้ใช้รายบุคคล (รองรับ filter ?status=active|history)
exports.getUserBookings = async (req, res) => {
  try {
    const { userId } = req.params;
    const { status } = req.query; // "active" หรือ "history"

    // กำหนด statusCondition ตาม tab ที่ Frontend ส่งมา
    let statusCondition = '';
    if (status === 'active') {
      // ตั๋วที่ยังไม่หมดอายุ: paid/confirmed + วันเดินทางยังไม่ผ่านไป
      statusCondition = `AND b.status IN ('paid', 'confirmed', 'reserved', 'booked', 'ยืนยันแล้ว')
                         AND s.departure_date >= CURRENT_DATE`;
    } else if (status === 'history') {
      // ประวัติ: ที่ยกเลิก หรือเสร็จสิ้น หรือวันเดินทางผ่านไปแล้ว
      statusCondition = `AND (
        b.status IN ('cancelled', 'completed', 'ยกเลิก', 'เสร็จสิ้น')
        OR (b.status IN ('paid', 'confirmed') AND s.departure_date < CURRENT_DATE)
      )`;
    }

    const query = `
      SELECT 
        b.id,
        b.booking_code,
        b.seat_number,
        b.total_price,
        b.status,
        b.payment_method,
        b.created_at,
        s.id AS trip_id,
        s.departure_date AS travel_date,
        s.departure_time,
        s.arrival_time,
        s.price,
        s.bus_type,
        r.start_location AS origin,
        r.end_location AS destination
      FROM bookings b
      JOIN schedules s ON b.trip_id = s.id
      JOIN routes r ON s.route_id = r.id
      WHERE b.user_id = $1
      ${statusCondition}
      ORDER BY b.created_at DESC
    `;

    const result = await db.query(query, [userId]);

    return res.status(200).json(result.rows);
  } catch (err) {
    console.error("Error in getUserBookings:", err);
    return res.status(500).json({ 
      success: false, 
      message: 'ไม่สามารถดึงข้อมูลการจองได้', 
      error: err.message 
    });
  }
};

// ==========================================
// 2. ระบบการแจ้งเตือน (Notifications)
// ==========================================

// สร้างตาราง notifications หากยังไม่มีในฐานข้อมูล
const initNotificationTable = async () => {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        type VARCHAR(50) DEFAULT 'info',
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
  } catch (err) {
    console.error("Error creating notifications table:", err.message);
  }
};

// ดึงรายการแจ้งเตือนทั้งหมดของผู้ใช้ (พร้อมสร้างการแจ้งเตือนตั๋วเดินทาง และ แจ้งเตือนยังไม่ได้เชื่อม LINE อัตโนมัติ)
exports.getUserNotifications = async (req, res) => {
  try {
    const { userId } = req.params;
    await initNotificationTable();

    // 🟢 1. ตรวจสอบการเชื่อมต่อ LINE
    const userResult = await db.query('SELECT id, line_user_id FROM users WHERE id = $1', [userId]);
    if (userResult.rows.length > 0) {
      const u = userResult.rows[0];
      if (!u.line_user_id || String(u.line_user_id).trim() === '') {
        const lineNotifCheck = await db.query(
          `SELECT id FROM notifications WHERE user_id = $1 AND title LIKE '%LINE%'`,
          [userId]
        );
        if (lineNotifCheck.rows.length === 0) {
          await db.query(
            `INSERT INTO notifications (user_id, title, message, type)
             VALUES ($1, $2, $3, $4)`,
            [
              userId,
              'ยังไม่ได้เชื่อมต่อบัญชี LINE',
              'คุณยังไม่ได้เชื่อมต่อบัญชี LINE กรุณาเชื่อมต่อ LINE ในหน้าโปรไฟล์เพื่อรับการแจ้งเตือนตั๋วเดินทางผ่าน LINE ทันที',
              'warning'
            ]
          );
        }
      }
    }

    // 🟢 2. ซิงก์การแจ้งเตือนตั๋วเดินทางจากการจอง (Bookings)
    const bookingsResult = await db.query(
      `SELECT b.id, b.booking_code, b.seat_number, b.created_at, r.start_location, r.end_location 
       FROM bookings b
       JOIN schedules s ON b.trip_id = s.id
       JOIN routes r ON s.route_id = r.id
       WHERE b.user_id = $1`,
      [userId]
    );

    for (const b of bookingsResult.rows) {
      const notifCheck = await db.query(
        `SELECT id FROM notifications WHERE user_id = $1 AND (message LIKE $2 OR title LIKE $2)`,
        [userId, `%${b.booking_code}%`]
      );
      if (notifCheck.rows.length === 0) {
        await db.query(
          `INSERT INTO notifications (user_id, title, message, type, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            userId,
            `สำรองตั๋วรถสำเร็จ [รหัส: ${b.booking_code}]`,
            `คุณได้ทำการสำรองที่นั่ง ${b.seat_number} เส้นทาง ${b.start_location} - ${b.end_location} เรียบร้อยแล้ว`,
            'success',
            b.created_at || new Date()
          ]
        );
      }
    }

    // 🟢 3. ดึงรายการแจ้งเตือนทั้งหมด
    const notifs = await db.query(
      `SELECT id, user_id, title, message, type, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [userId]
    );

    return res.status(200).json(notifs.rows);
  } catch (err) {
    console.error("Error in getUserNotifications:", err);
    return res.status(500).json({ 
      success: false, 
      message: 'ไม่สามารถดึงข้อมูลแจ้งเตือนได้', 
      error: err.message 
    });
  }
};

// ดึงจำนวนการแจ้งเตือนที่ยังไม่ได้อ่าน
exports.getUnreadNotificationsCount = async (req, res) => {
  try {
    const { userId } = req.params;
    await initNotificationTable();

    const result = await db.query(
      `SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = false`,
      [userId]
    );
    const count = Number(result.rows[0].count) || 0;
    return res.status(200).json({ success: true, count, unreadCount: count });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// อ่านการแจ้งเตือนทั้งหมด
exports.markAllNotificationsAsRead = async (req, res) => {
  try {
    const { userId } = req.params;
    await initNotificationTable();

    await db.query(
      `UPDATE notifications SET is_read = true WHERE user_id = $1`,
      [userId]
    );
    return res.status(200).json({ success: true, message: 'อ่านทั้งหมดแล้ว' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// อ่านการแจ้งเตือนรายการเดียว
exports.markNotificationAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    await initNotificationTable();

    await db.query(
      `UPDATE notifications SET is_read = true WHERE id = $1`,
      [id]
    );
    return res.status(200).json({ success: true, message: 'อ่านแล้ว' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};
