const db = require('../config/db');
const lineService = require('../services/lineService');

const initTable = () => db.query(`
  CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) DEFAULT 'info',
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`);

const list = async (req, res) => {
  try {
    await initTable();
    const result = await db.query(`
      SELECT n.id, n.title, n.message, n.type, n.is_read, n.created_at,
             n.user_id, COALESCE(u.full_name, u.username, u.email, 'ไม่ทราบชื่อ') AS recipient,
             u.line_user_id
      FROM notifications n
      LEFT JOIN users u ON u.id = n.user_id
      ORDER BY n.created_at DESC, n.id DESC
      LIMIT 200
    `);
    res.json(result.rows);
  } catch (error) {
    console.error('Error listing admin notifications:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถโหลดประวัติการแจ้งเตือนได้' });
  }
};

const sendTest = async (req, res) => {
  const { lineUserId, userId, title = 'ข้อความจากผู้ดูแลระบบ', message } = req.body || {};
  if (!message?.trim()) return res.status(400).json({ success: false, message: 'กรุณากรอกข้อความ' });
  if (!lineUserId?.trim() && !userId) return res.status(400).json({ success: false, message: 'กรุณาระบุ LINE User ID หรือผู้รับ' });

  try {
    await initTable();
    const target = await db.query(
      `SELECT id, line_user_id, COALESCE(full_name, username, email, 'ไม่ทราบชื่อ') AS recipient
       FROM users WHERE ($1::int IS NOT NULL AND id = $1) OR ($2::text IS NOT NULL AND line_user_id = $2) LIMIT 1`,
      [userId ? Number(userId) : null, lineUserId?.trim() || null]
    );
    if (!target.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบผู้ใช้ที่ผูก LINE นี้ในระบบ' });
    const user = target.rows[0];
    const inserted = await db.query(
      `INSERT INTO notifications (user_id, title, message, type) VALUES ($1, $2, $3, 'info') RETURNING id, created_at`,
      [user.id, title.trim().slice(0, 255), message.trim()]
    );

    let lineSent = false;
    let lineWarning = null;
    if (user.line_user_id) {
      try {
        const result = await lineService.pushMessage(user.line_user_id, `${title.trim()}\n\n${message.trim()}`);
        lineSent = !!result.sent;
        if (result.skipped) lineWarning = 'บันทึกในระบบแล้ว แต่ยังไม่ได้ส่ง LINE เพราะยังไม่ได้ตั้งค่า Messaging API token';
      } catch (error) {
        lineWarning = `บันทึกในระบบแล้ว แต่ส่ง LINE ไม่สำเร็จ: ${error.message}`;
      }
    }
    res.status(201).json({ success: true, notification: inserted.rows[0], recipient: user.recipient, lineSent, warning: lineWarning });
  } catch (error) {
    console.error('Error sending admin notification:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถส่งแจ้งเตือนได้' });
  }
};

module.exports = { list, sendTest };
