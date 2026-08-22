const jwt = require('jsonwebtoken');
const db = require('../config/db');
const lineService = require('../services/lineService');

const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey_your_long_random_string_2026';
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

// ==========================================
// LINE OAuth2 Auth Controller
// แปลงจาก PHP LineLogin class → Express Controller
// ==========================================

// GET /api/auth/line
// สร้าง LINE Auth URL แล้ว redirect ผู้ใช้ไป LINE
// Query params:
//   ?mode=link&token=JWT  → เชื่อม LINE กับบัญชีที่มีอยู่
//   (ไม่มี / mode=login)  → Login ด้วย LINE
exports.getLineAuthUrl = (req, res) => {
  try {
    if (!lineService.isConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'LINE Login ยังไม่ได้ตั้งค่า กรุณาเพิ่ม LINE_CLIENT_ID, LINE_CLIENT_SECRET, LINE_REDIRECT_URL ใน .env',
      });
    }

    const mode  = req.query.mode  || 'login';
    const token = req.query.token || '';

    // ฝัง mode+token ลงใน state เพื่อให้ callback รู้ context
    const statePayload = `${mode}|${token}`;
    const encodedState = Buffer.from(statePayload).toString('base64url');
    const { url: authUrl } = lineService.getAuthUrl(encodedState);

    console.log(`[LINE Auth] mode=${mode} redirect→LINE`);
    return res.redirect(authUrl);
  } catch (err) {
    console.error('[LINE Auth] getLineAuthUrl error:', err.message);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/auth/line/callback
// ใช้เมื่อ LINE Callback ชี้มาที่ Backend โดยตรง (ไม่ใช้กับ ngrok profile flow)
exports.handleCallback = async (req, res) => {
  const { code, state, error: lineError } = req.query;

  if (lineError || !code) {
    console.warn('[LINE Callback] error or no code:', lineError);
    return res.redirect(`${CLIENT_URL}/login?error=line_cancelled`);
  }

  try {
    // ถอด mode และ token จาก state
    let mode = 'login';
    let frontendToken = '';
    try {
      const statePayload = Buffer.from(String(state || ''), 'base64url').toString('utf8');
      const parts = statePayload.split('|');
      mode = parts[0] || 'login';
      frontendToken = parts[1] || '';
    } catch (_) {}

    const isLinkMode = mode === 'link';

    // แลก code → token (เหมือน token() ใน PHP)
    const tokenData = await lineService.getToken(code);
    if (tokenData.error) {
      return res.redirect(`${CLIENT_URL}/login?error=line_token_failed`);
    }

    // ถอด profile จาก id_token (เหมือน profileFormIdToken() ใน PHP)
    const profile = lineService.parseIdToken(tokenData);
    if (!profile.line_user_id && tokenData.access_token) {
      const api = await lineService.getProfile(tokenData.access_token);
      profile.line_user_id = api.userId    || '';
      if (!profile.name)    profile.name    = api.displayName || '';
      if (!profile.picture) profile.picture = api.pictureUrl  || '';
    }

    if (!profile.line_user_id) {
      return res.redirect(`${CLIENT_URL}/login?error=line_no_userid`);
    }

    if (isLinkMode) {
      if (!frontendToken) {
        return res.redirect(`${CLIENT_URL}/passenger/profile?line_error=no_token`);
      }
      try {
        const decoded = jwt.verify(frontendToken, JWT_SECRET);
        const userId = decoded.id || decoded.userId;
        const existing = await db.query(
          'SELECT id FROM users WHERE line_user_id = $1 AND id != $2',
          [profile.line_user_id, userId]
        );
        if (existing.rows.length > 0) {
          return res.redirect(`${CLIENT_URL}/passenger/profile?line_error=already_linked`);
        }
        await db.query(
          `UPDATE users SET line_user_id=$1,
           picture_url=CASE WHEN (picture_url IS NULL OR picture_url='') AND $2::text IS NOT NULL THEN $2::text ELSE picture_url END
           WHERE id=$3`,
          [profile.line_user_id, profile.picture || null, userId]
        );
        return res.redirect(`${CLIENT_URL}/passenger/profile?line_linked=success`);
      } catch (jwtErr) {
        return res.redirect(`${CLIENT_URL}/passenger/profile?line_error=token_invalid`);
      }
    }

    // LOGIN mode
    let userRow = null;
    const byLine = await db.query(
      `SELECT id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id
       FROM users WHERE line_user_id=$1`, [profile.line_user_id]
    );
    if (byLine.rows.length > 0) {
      userRow = byLine.rows[0];
    } else if (profile.email) {
      const byEmail = await db.query(
        `SELECT id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id
         FROM users WHERE email=$1`, [profile.email]
      );
      if (byEmail.rows.length > 0) {
        userRow = byEmail.rows[0];
        await db.query(
          `UPDATE users SET line_user_id=$1,
           picture_url=CASE WHEN (picture_url IS NULL OR picture_url='') AND $2::text IS NOT NULL THEN $2::text ELSE picture_url END
           WHERE id=$3`,
          [profile.line_user_id, profile.picture || null, userRow.id]
        );
        userRow.line_user_id = profile.line_user_id;
      }
    }

    if (!userRow) {
      const displayName = profile.name || ('LINE_' + profile.line_user_id.slice(0, 8));
      const newUser = await db.query(
        `INSERT INTO users (full_name, name, email, line_user_id, picture_url, role)
         VALUES ($1,$1,$2,$3,$4,'passenger')
         RETURNING id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id`,
        [displayName, profile.email || null, profile.line_user_id, profile.picture || null]
      );
      userRow = newUser.rows[0];
    }

    const token = jwt.sign(
      { id: userRow.id, userId: userRow.id, role: userRow.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );

    const userData = encodeURIComponent(JSON.stringify({
      id: userRow.id,
      name: userRow.full_name || userRow.username,
      username: userRow.username,
      role: userRow.role,
      picture_url: userRow.picture_url,
      line_user_id: userRow.line_user_id,
    }));

    return res.redirect(`${CLIENT_URL}/line-callback?token=${encodeURIComponent(token)}&user=${userData}`);
  } catch (err) {
    console.error('[LINE Callback] error:', err);
    return res.redirect(`${CLIENT_URL}/login?error=line_server_error`);
  }
};

// ==========================================
// POST /api/auth/line/exchange-code
// Frontend เรียกเมื่อ LINE redirect กลับมาที่ /passenger/profile?code=xxx
// รับ { code, state, mode, token } แล้ว exchange → คืน JSON
// ==========================================
exports.exchangeCode = async (req, res) => {
  const { code, state, mode: reqMode, token: frontendToken } = req.body;

  if (!code) {
    return res.status(400).json({ success: false, message: 'กรุณาส่ง code จาก LINE' });
  }

  if (!lineService.isConfigured()) {
    return res.status(503).json({ success: false, message: 'LINE Login ยังไม่ได้ตั้งค่าใน .env' });
  }

  try {
    // แลก code → token (เหมือน token() ใน PHP)
    const tokenData = await lineService.getToken(code);
    if (tokenData.error) {
      console.error('[LINE exchange] Token error:', tokenData);
      return res.status(400).json({ success: false, message: 'แลก LINE token ไม่สำเร็จ: ' + tokenData.error_description });
    }

    // ถอด profile จาก id_token (เหมือน profileFormIdToken() ใน PHP)
    const profile = lineService.parseIdToken(tokenData);

    // ถ้า id_token ไม่มีข้อมูล → ดึงจาก LINE API (เหมือน profile() ใน PHP)
    if (!profile.line_user_id && tokenData.access_token) {
      const apiProfile = await lineService.getProfile(tokenData.access_token);
      profile.line_user_id = apiProfile.userId    || '';
      if (!profile.name)    profile.name    = apiProfile.displayName || '';
      if (!profile.picture) profile.picture = apiProfile.pictureUrl  || '';
    }

    if (!profile.line_user_id) {
      return res.status(400).json({ success: false, message: 'ไม่พบ LINE User ID' });
    }

    console.log(`[LINE exchange] mode=${reqMode} lineUserId=${profile.line_user_id}`);

    // ── MODE: LINK (เชื่อม LINE กับบัญชีที่มีอยู่) ─────────────────────────
    if (reqMode === 'link' && frontendToken) {
      try {
        const decoded = jwt.verify(frontendToken, JWT_SECRET);
        const userId = decoded.id || decoded.userId;

        // ตรวจ duplicate
        const existing = await db.query(
          'SELECT id FROM users WHERE line_user_id=$1 AND id!=$2',
          [profile.line_user_id, userId]
        );
        if (existing.rows.length > 0) {
          return res.status(409).json({ success: false, message: 'LINE ID นี้ถูกผูกกับบัญชีอื่นแล้ว' });
        }

        // อัพเดท LINE ID + รูปจาก LINE (ถ้ายังไม่มีรูปเดิม)
        const result = await db.query(
          `UPDATE users SET line_user_id=$1,
           picture_url=CASE WHEN (picture_url IS NULL OR picture_url='') AND $2::text IS NOT NULL THEN $2::text ELSE picture_url END
           WHERE id=$3
           RETURNING id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id`,
          [profile.line_user_id, profile.picture || null, userId]
        );

        if (result.rows.length === 0) {
          return res.status(404).json({ success: false, message: 'ไม่พบผู้ใช้งาน' });
        }

        console.log(`[LINE exchange] Linked: userId=${userId} → lineId=${profile.line_user_id}`);
        return res.status(200).json({
          success: true,
          message: 'เชื่อมต่อ LINE สำเร็จ',
          user: result.rows[0],
          line_user_id: profile.line_user_id,
          picture: profile.picture,
        });
      } catch (jwtErr) {
        return res.status(401).json({ success: false, message: 'Token ไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่' });
      }
    }

    // ── MODE: LOGIN (เข้าสู่ระบบด้วย LINE) ────────────────────────────────
    let userRow = null;
    const byLine = await db.query(
      `SELECT id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id
       FROM users WHERE line_user_id=$1`, [profile.line_user_id]
    );

    if (byLine.rows.length > 0) {
      userRow = byLine.rows[0];
    } else if (profile.email) {
      const byEmail = await db.query(
        `SELECT id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id
         FROM users WHERE email=$1`, [profile.email]
      );
      if (byEmail.rows.length > 0) {
        userRow = byEmail.rows[0];
        await db.query(
          `UPDATE users SET line_user_id=$1,
           picture_url=CASE WHEN (picture_url IS NULL OR picture_url='') AND $2 IS NOT NULL THEN $2 ELSE picture_url END
           WHERE id=$3`,
          [profile.line_user_id, profile.picture || null, userRow.id]
        );
        userRow.line_user_id = profile.line_user_id;
      }
    }

    if (!userRow) {
      const displayName = profile.name || ('LINE_' + profile.line_user_id.slice(0, 8));
      const newUser = await db.query(
        `INSERT INTO users (full_name, name, email, line_user_id, picture_url, role)
         VALUES ($1,$1,$2,$3,$4,'passenger')
         RETURNING id, COALESCE(username,name) AS username, email, full_name, role, picture_url, line_user_id`,
        [displayName, profile.email || null, profile.line_user_id, profile.picture || null]
      );
      userRow = newUser.rows[0];
      console.log(`[LINE exchange] Created new user id=${userRow.id}`);
    }

    const jwtToken = jwt.sign(
      { id: userRow.id, userId: userRow.id, role: userRow.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );

    return res.status(200).json({
      success: true,
      message: 'เข้าสู่ระบบด้วย LINE สำเร็จ',
      token: jwtToken,
      user: {
        id: userRow.id,
        name: userRow.full_name || userRow.username,
        username: userRow.username,
        role: userRow.role,
        picture_url: userRow.picture_url,
        line_user_id: userRow.line_user_id,
      },
    });
  } catch (err) {
    console.error('[LINE exchange] error:', err);
    return res.status(500).json({ success: false, message: 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์', error: err.message });
  }
};
