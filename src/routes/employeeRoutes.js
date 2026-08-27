const express = require('express');
const router = express.Router();
const controller = require('../controllers/employeeController');
const { verifyToken } = require('../middlewares/authMiddleware');

router.use(verifyToken, (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
  next();
});
router.get('/', controller.listEmployees);
router.post('/', controller.createEmployee);
router.put('/:id', controller.updateEmployee);
router.put('/:id/status', controller.setStatus);
router.delete('/:id', controller.archiveEmployee);
module.exports = router;
