const express = require('express');
const router = express.Router();
const busController = require('../controllers/busController');
const scheduleController = require('../controllers/scheduleController');
const { verifyToken } = require('../middlewares/authMiddleware');

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
  next();
};

router.get('/', busController.searchSchedules);
router.get('/popular', busController.getPopularTrips);
router.get('/:id', busController.getTripById);
router.post('/', verifyToken, requireAdmin, scheduleController.saveSchedule);
router.put('/:id', verifyToken, requireAdmin, scheduleController.updateSchedule);
router.delete('/:id', verifyToken, requireAdmin, scheduleController.deleteSchedule);
module.exports = router;
