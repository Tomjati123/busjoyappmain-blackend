const express = require('express');
const router = express.Router();
const controller = require('../controllers/routeController');
const { verifyToken } = require('../middlewares/authMiddleware');

const adminOnly = (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
  next();
};

router.use(verifyToken, adminOnly);
router.get('/', controller.listRoutes);
router.post('/', controller.saveRoute);
router.put('/:id', controller.updateRoute);
router.delete('/:id', controller.deleteRoute);

module.exports = router;
