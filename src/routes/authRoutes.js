const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const lineAuthController = require('../controllers/lineAuthController');

// ─── Email/Password Auth ──────────────────────────────────
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/request-password-reset', authController.requestPasswordReset);
router.post('/reset-password', authController.resetPassword);

// ─── LINE OAuth2 Login v2.1 ───────────────────────────────
// GET /api/auth/line          → redirect ไป LINE Authorization URL
// GET /api/auth/line?mode=link&token=JWT → redirect เพื่อ link บัญชีที่มีอยู่
router.get('/line', lineAuthController.getLineAuthUrl);

// GET /api/auth/line/callback → LINE redirect กลับมาพร้อม code และ state
router.get('/line/callback', lineAuthController.handleCallback);

module.exports = router;
