const express = require('express');
const router = express.Router();
const busController = require('../controllers/busController');

// นำเข้า Middleware สำหรับตรวจสอบ Token เพื่อดึงข้อมูล user.id
const { verifyToken } = require('../middlewares/authMiddleware');

// ==========================================
// 🟢 1. Static Routes (ค้นหาและเที่ยวรถแนะนำ)
// ==========================================
router.get('/', busController.searchSchedules);
router.get('/search', busController.searchSchedules);
router.get('/popular', busController.getPopularTrips);

// ==========================================
// 🟢 2. GET Routes (ดึงรายละเอียดเที่ยวรถและผังที่นั่ง)
// ==========================================
// ดึงข้อมูลเที่ยวรถแบบระบุ ID
router.get('/:id', busController.getTripById);

// ดึงผังที่นั่ง 32 ตัวแบบ Real-time (รองรับทั้ง /:id/seats และ /occupied-seats/:scheduleId เพื่อไม่ให้ Frontend พัง)
router.get('/:id/seats', busController.getOccupiedSeats);
router.get('/occupied-seats/:scheduleId', busController.getOccupiedSeats);

// ==========================================
// 🟢 3. POST Routes (ระบบล็อกที่นั่งชั่วคราว / คืนที่นั่ง)
// ==========================================
// กั๊กที่นั่งชั่วคราว 10 นาที (ใส่ verifyToken เพื่อระบุตัวตนผู้จองลงฐานข้อมูล)
router.post('/:id/seats/reserve', verifyToken, busController.reserveSeats);

// พนักงานหรือระบบยกเลิกการกั๊กที่นั่ง
router.post('/:id/seats/release', verifyToken, (req, res, next) => {
	if (req.user?.role !== 'staff' && req.user?.role !== 'admin') {
		return res.status(403).json({ success: false, message: 'เฉพาะพนักงานเท่านั้นที่สามารถคืนที่นั่งได้' });
	}
	next();
}, busController.releaseSeats);

module.exports = router;