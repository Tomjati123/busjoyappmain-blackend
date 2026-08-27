const db = require('../config/db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

exports.register = async (req, res) => {
  const { fullName, email, password, phone, gender, address, age } = req.body;

  if (!fullName?.trim() || !email?.trim() || !password || !phone?.trim()) {
    return res.status(400).json({ success: false, message: 'กรุณากรอกชื่อ อีเมล เบอร์โทรศัพท์ และรหัสผ่านให้ครบถ้วน' });
  }

  if (password.length < 6) {
    return res.status(400).json({ success: false, message: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const query = `
      INSERT INTO users (full_name, username, email, password_hash, phone, gender, address, age, role, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'passenger', true)
      RETURNING id, full_name, email, role
    `;
    const normalizedEmail = email.trim().toLowerCase();
    const { rows } = await db.query(query, [
      fullName.trim(),
      normalizedEmail,
      normalizedEmail,
      hashedPassword,
      phone.trim(),
      gender || null,
      address?.trim() || null,
      age ? Number(age) : null,
    ]);
    res.status(201).json({ success: true, user: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'อีเมลนี้มีบัญชีอยู่แล้ว' });
    }
    console.error('Registration error:', err);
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

    // ส่งข้อมูลโปรไฟล์ที่หน้าเว็บต้องใช้กลับไปพร้อมการล็อกอินด้วย
    // โดยเฉพาะ line_user_id เพื่อให้สถานะ LINE แสดงได้ทันที
    // โดยไม่ต้องเข้าไปที่หน้าโปรไฟล์เพื่อโหลดข้อมูลซ้ำ
    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.full_name,
        full_name: user.full_name,
        username: user.username,
        email: user.email,
        role: user.role,
        gender: user.gender,
        address: user.address,
        age: user.age,
        picture_url: user.picture_url,
        line_user_id: user.line_user_id,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};
