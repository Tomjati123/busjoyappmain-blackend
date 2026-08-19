const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { verifyToken } = require('../middlewares/authMiddleware');

// ==========================================
// Profile Routes (ต้อง login ก่อน)
// ==========================================
router.get('/profile', verifyToken, userController.getProfile);
router.put('/profile', verifyToken, userController.updateProfile);
router.post('/profile/link-line', verifyToken, userController.linkLine);

// ==========================================
// User-specific Routes
// ==========================================
router.get('/:userId/bookings', userController.getUserBookings);
router.get('/:userId/notifications', userController.getUserNotifications);
router.get('/:userId/notifications/unread-count', userController.getUnreadNotificationsCount);
router.post('/:userId/notifications/read-all', userController.markAllNotificationsAsRead);
router.patch('/:userId/notifications/read-all', userController.markAllNotificationsAsRead);

module.exports = router;