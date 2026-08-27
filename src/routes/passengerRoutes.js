const express = require('express');
const router = express.Router();
const controller = require('../controllers/passengerController');
const { verifyToken } = require('../middlewares/authMiddleware');

router.use(verifyToken, (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
  next();
});
router.get('/', controller.listPassengers);
router.post('/', controller.createPassenger);
router.put('/:id', controller.updatePassenger);
router.put('/:id/status', controller.setStatus);
router.put('/:id/reset-password', controller.resetPassword);
module.exports = router;
