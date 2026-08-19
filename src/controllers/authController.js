const db = require('../config/db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

exports.register = async (req, res) => {
  const { fullName, email, password, phone } = req.body;
  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const query = `
      INSERT INTO users (full_name, email, password_hash, phone)
      VALUES ($1, $2, $3, $4) RETURNING id, full_name, email, role
    `;
    const { rows } = await db.query(query, [fullName, email, hashedPassword, phone]);
    res.status(201).json({ success: true, user: rows[0] });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
};

exports.login = async (req, res) => {
  const { email, password } = req.body;
  try {
    const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (rows.length === 0) return res.status(401).json({ message: 'ไม่พบผู้ใช้' });

    const user = rows[0];
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ message: 'รหัสผ่านไม่ถูกต้อง' });

    const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey_your_long_random_string_2026';
    const token = jwt.sign(
      { id: user.id, userId: user.id, role: user.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );

    res.json({ success: true, token, user: { id: user.id, name: user.full_name, role: user.role } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};