const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey_your_long_random_string_2026';

exports.verifyToken = (req, res, next) => {
  // ดึง Token จาก Header "Authorization: Bearer <token>"
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  const cleanToken = (token && token !== 'undefined' && token !== 'null' && token !== '""') ? token : null;

  console.log('--- verifyToken Debug ---');
  console.log('Authorization Header:', authHeader);
  console.log('Extracted Token:', cleanToken ? cleanToken.substring(0, 15) + '...' : 'none');

  if (!cleanToken) {
    console.log('Verification failed: No valid token provided');
    return res.status(401).json({ success: false, message: 'Access Denied: ไม่มี Token หรือยังไม่ได้เข้าสู่ระบบ' });
  }

  try {
    // ถอดรหัส Token ด้วย Secret Key จากไฟล์ .env
    const verified = jwt.verify(cleanToken, JWT_SECRET);
    console.log('Token verified successfully. User payload:', verified);
    req.user = verified; // เก็บข้อมูล user ไว้ใน req (req.user.id / req.user.userId)
    next();
  } catch (err) {
    console.error('JWT verification error:', err.message);
    res.status(401).json({ success: false, message: 'Token ไม่ถูกต้อง หรือหมดอายุ (กรุณาเข้าสู่ระบบใหม่)', error: err.message });
  }
};