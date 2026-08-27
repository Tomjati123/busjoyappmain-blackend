const express = require('express');
const router = express.Router();
const controller = require('../controllers/fleetBusController');
const { verifyToken } = require('../middlewares/authMiddleware');

router.use(verifyToken, (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
  next();
});
router.get('/', controller.listBuses);
router.post('/', controller.createBus);
router.put('/:id', controller.updateBus);
router.delete('/:id', controller.deleteBus);
module.exports = router;
