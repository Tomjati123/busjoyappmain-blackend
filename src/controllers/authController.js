const db = require('../config/db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { sendPasswordResetEmail } = require('../services/email');

const clientUrl = () => process.env.CLIENT_URL || 'http://localhost:5173';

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
  const email = req.body?.email?.trim().toLowerCase();
  const password = req.body?.password;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'กรุณากรอกอีเมลและรหัสผ่าน',
    });
  }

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
    console.error('Login error:', err.message);
    const databaseUnavailable = ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(err.code)
      || /connection terminated|timeout|connect/i.test(err.message || '');

    return res.status(databaseUnavailable ? 503 : 500).json({
      success: false,
      message: databaseUnavailable
        ? 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง'
        : 'ไม่สามารถเข้าสู่ระบบได้ในขณะนี้',
    });
  }
};

exports.requestPasswordReset = async (req, res) => {
  const email = req.body?.email?.trim().toLowerCase();
  const genericResponse = { success: true, message: 'หากอีเมลนี้มีบัญชีอยู่ ระบบได้ส่งลิงก์เปลี่ยนรหัสผ่านให้แล้ว' };
  if (!email) return res.status(200).json(genericResponse);

  try {
    const result = await db.query(
      `SELECT id, email FROM users WHERE LOWER(email) = $1 AND COALESCE(is_active, true) = true LIMIT 1`,
      [email]
    );
    if (result.rows.length === 0) return res.status(200).json(genericResponse);

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await db.query('DELETE FROM password_reset_tokens WHERE user_id = $1 OR expires_at < NOW()', [result.rows[0].id]);
    await db.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '15 minutes')`,
      [result.rows[0].id, tokenHash]
    );
    try {
      await sendPasswordResetEmail({ to: result.rows[0].email, resetUrl: `${clientUrl()}/forgot-password?token=${rawToken}` });
    } catch (emailError) {
      await db.query('DELETE FROM password_reset_tokens WHERE token_hash = $1', [tokenHash]);
      throw emailError;
    }
    return res.status(200).json(genericResponse);
  } catch (err) {
    console.error('Password reset request error:', err);
    return res.status(err.code === 'SMTP_NOT_CONFIGURED' ? 503 : 500).json({
      success: false,
      message: err.code === 'SMTP_NOT_CONFIGURED'
        ? 'ระบบยังไม่ได้ตั้งค่าการส่งอีเมล กรุณาติดต่อผู้ดูแลระบบ'
        : 'ไม่สามารถส่งอีเมลได้ในขณะนี้ กรุณาลองใหม่ภายหลัง',
    });
  }
};

exports.resetPassword = async (req, res) => {
  const token = req.body?.token;
  const newPassword = req.body?.newPassword;
  if (!token || !newPassword) {
    return res.status(400).json({ success: false, message: 'ลิงก์เปลี่ยนรหัสผ่านไม่ถูกต้อง' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ success: false, message: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
  }
  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const tokenResult = await db.query(
      `SELECT user_id FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1`,
      [tokenHash]
    );
    if (tokenResult.rows.length === 0) {
      return res.status(400).json({ success: false, message: 'ลิงก์หมดอายุหรือไม่ถูกต้อง กรุณาขอลิงก์ใหม่' });
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const result = await db.query(
      `UPDATE users SET password_hash = $1 WHERE id = $2 AND COALESCE(is_active, true) = true RETURNING id`,
      [passwordHash, tokenResult.rows[0].user_id]
    );
    if (result.rowCount === 0) {
      return res.status(400).json({ success: false, message: 'ไม่สามารถเปลี่ยนรหัสผ่านของบัญชีนี้ได้' });
    }
    await db.query('DELETE FROM password_reset_tokens WHERE token_hash = $1', [tokenHash]);
    return res.json({ success: true, message: 'เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่' });
  } catch (err) {
    console.error('Password reset error:', err);
    const databaseUnavailable = ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(err.code);
    return res.status(databaseUnavailable ? 503 : 500).json({
      success: false,
      message: databaseUnavailable
        ? 'ระบบฐานข้อมูลไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง'
        : 'ไม่สามารถเปลี่ยนรหัสผ่านได้ในขณะนี้',
    });
  }
};
