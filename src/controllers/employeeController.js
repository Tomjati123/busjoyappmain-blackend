const db = require('../config/db');
const bcrypt = require('bcrypt');

const fields = `id, full_name, username, email, role, COALESCE(is_active, true) AS is_active, last_login, created_at`;

const listEmployees = async (req, res) => {
  try {
    const result = await db.query(`SELECT ${fields} FROM users WHERE role IN ('staff', 'admin') ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, id DESC`);
    res.json(result.rows);
  } catch (error) { console.error('Error listing employees:', error); res.status(500).json({ success: false, message: 'ไม่สามารถโหลดข้อมูลพนักงานได้' }); }
};

const validate = (body, isNew) => {
  if (!body.fullName?.trim() && !body.full_name?.trim()) return 'กรุณากรอกชื่อ-นามสกุล';
  if (!body.username?.trim() || !body.email?.trim() || !['staff', 'admin'].includes(body.role)) return 'กรุณากรอกข้อมูลพนักงานให้ครบถ้วน';
  if (isNew && (!body.password || body.password.length < 6)) return 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';
  return null;
};

const createEmployee = async (req, res) => {
  const message = validate(req.body, true); if (message) return res.status(400).json({ success: false, message });
  const { fullName, full_name, username, email, role, password, is_active = true } = req.body;
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await db.query(`INSERT INTO users (full_name, username, email, password_hash, role, is_active) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${fields}`, [(fullName || full_name).trim(), username.trim(), email.trim(), hash, role, Boolean(is_active)]);
    res.status(201).json(result.rows[0]);
  } catch (error) { if (error.code === '23505') return res.status(409).json({ success: false, message: 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่แล้ว' }); console.error('Error creating employee:', error); res.status(500).json({ success: false, message: 'ไม่สามารถเพิ่มพนักงานได้' }); }
};

const updateEmployee = async (req, res) => {
  const message = validate(req.body, false); if (message) return res.status(400).json({ success: false, message });
  const { fullName, full_name, username, email, role, password, is_active = true } = req.body;
  try {
    const values = [(fullName || full_name).trim(), username.trim(), email.trim(), role, Boolean(is_active), req.params.id];
    let query = `UPDATE users SET full_name = $1, username = $2, email = $3, role = $4, is_active = $5`;
    if (password) { values.splice(5, 0, await bcrypt.hash(password, 10)); query += `, password_hash = $6 WHERE id = $7`; } else query += ` WHERE id = $6`;
    const result = await db.query(`${query} RETURNING ${fields}`, values);
    if (!result.rows.length || !['staff', 'admin'].includes(result.rows[0].role)) return res.status(404).json({ success: false, message: 'ไม่พบพนักงานนี้' });
    res.json(result.rows[0]);
  } catch (error) { if (error.code === '23505') return res.status(409).json({ success: false, message: 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่แล้ว' }); console.error('Error updating employee:', error); res.status(500).json({ success: false, message: 'ไม่สามารถแก้ไขข้อมูลได้' }); }
};

const setStatus = async (req, res) => {
  try { const result = await db.query(`UPDATE users SET is_active = $1 WHERE id = $2 AND role IN ('staff', 'admin') RETURNING ${fields}`, [Boolean(req.body.is_active), req.params.id]); if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบพนักงานนี้' }); res.json(result.rows[0]); }
  catch (error) { res.status(500).json({ success: false, message: 'ไม่สามารถเปลี่ยนสถานะได้' }); }
};

const archiveEmployee = async (req, res) => {
  try { const result = await db.query(`UPDATE users SET is_active = false WHERE id = $1 AND role IN ('staff', 'admin') RETURNING id`, [req.params.id]); if (!result.rows.length) return res.status(404).json({ success: false, message: 'ไม่พบพนักงานนี้' }); res.json({ success: true, message: 'ระงับบัญชีพนักงานเรียบร้อยแล้ว' }); }
  catch (error) { res.status(500).json({ success: false, message: 'ไม่สามารถระงับบัญชีได้' }); }
};

module.exports = { listEmployees, createEmployee, updateEmployee, setStatus, archiveEmployee };
