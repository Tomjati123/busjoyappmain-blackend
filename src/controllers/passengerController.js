const db = require('../config/db');
const bcrypt = require('bcrypt');

const passengerFields = `id, full_name, username, email, gender, address, age, COALESCE(is_active, true) AS is_active, role`;

const listPassengers = async (req, res) => {
  try {
    const result = await db.query(`SELECT ${passengerFields} FROM users WHERE role IN ('passenger', 'user') OR role IS NULL ORDER BY id DESC`);
    res.json(result.rows);
  } catch (error) {
    console.error('Error listing passengers:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถโหลดข้อมูลผู้โดยสารได้' });
  }
};

const validate = (body, isNew) => {
  if (!body.full_name?.trim() || !body.username?.trim() || !body.email?.trim() || !body.gender?.trim() || !body.address?.trim() || Number(body.age) <= 0) return 'กรุณากรอกข้อมูลผู้โดยสารให้ครบถ้วน';
  if (isNew && !body.password) return 'กรุณากรอกรหัสผ่านสำหรับผู้โดยสารใหม่';
  if (isNew && body.password.length < 6) return 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';
  return null;
};

const createPassenger = async (req, res) => {
  const message = validate(req.body, true);
  if (message) return res.status(400).json({ success: false, message });
  const { full_name, username, email, gender, address, age, password } = req.body;
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await db.query(`INSERT INTO users (full_name, username, email, password_hash, gender, address, age, role, is_active) VALUES ($1, $2, $3, $4, $5, $6, $7, 'passenger', true) RETURNING ${passengerFields}`, [full_name.trim(), username.trim(), email.trim(), hash, gender, address.trim(), Number(age)]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่แล้ว' });
    console.error('Error creating passenger:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถเพิ่มผู้โดยสารได้' });
  }
};

const updatePassenger = async (req, res) => {
  const message = validate(req.body, false);
  if (message) return res.status(400).json({ success: false, message });
  const { full_name, username, email, gender, address, age, is_active = true } = req.body;
  try {
    const result = await db.query(`UPDATE users SET full_name = $1, username = $2, email = $3, gender = $4, address = $5, age = $6, is_active = $7 WHERE id = $8 AND role IN ('passenger', 'user') RETURNING ${passengerFields}`, [full_name.trim(), username.trim(), email.trim(), gender, address.trim(), Number(age), Boolean(is_active), req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบผู้โดยสารนี้' });
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่แล้ว' });
    console.error('Error updating passenger:', error);
    res.status(500).json({ success: false, message: 'ไม่สามารถแก้ไขข้อมูลได้' });
  }
};

const setStatus = async (req, res) => {
  try {
    const result = await db.query(`UPDATE users SET is_active = $1 WHERE id = $2 AND role IN ('passenger', 'user') RETURNING ${passengerFields}`, [Boolean(req.body.is_active), req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบผู้โดยสารนี้' });
    res.json(result.rows[0]);
  } catch (error) { res.status(500).json({ success: false, message: 'ไม่สามารถเปลี่ยนสถานะได้' }); }
};

const resetPassword = async (req, res) => {
  try {
    const hash = await bcrypt.hash('123456', 10);
    const result = await db.query(`UPDATE users SET password_hash = $1 WHERE id = $2 AND role IN ('passenger', 'user') RETURNING id`, [hash, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบผู้โดยสารนี้' });
    res.json({ success: true, message: 'รีเซ็ตรหัสผ่านเป็น 123456 เรียบร้อยแล้ว' });
  } catch (error) { res.status(500).json({ success: false, message: 'ไม่สามารถรีเซ็ตรหัสผ่านได้' }); }
};

module.exports = { listPassengers, createPassenger, updatePassenger, setStatus, resetPassword };
