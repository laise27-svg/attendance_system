const express = require('express');
const router = express.Router();
const AttendanceController = require('../controllers/attendance');
const { optionalAuth, authenticateToken, authorize } = require('../middleware/auth');

// Kiosk: auto-identify & record (publik, dipanggil terminal absensi)
router.post('/identify', (req, res, next) => AttendanceController.identifyAndRecord(req, res, next));

// Kiosk: publik
router.post('/', optionalAuth, (req, res, next) => AttendanceController.recordAttendance(req, res, next));
router.get('/recent', (req, res, next) => AttendanceController.getRecentLogs(req, res, next));
router.get('/user/:userId', optionalAuth, (req, res, next) => AttendanceController.getUserAttendance(req, res, next));
router.get('/device/:deviceId', (req, res, next) => AttendanceController.getDeviceAttendance(req, res, next));

// Admin only
router.get('/all', authenticateToken, authorize('admin'), (req, res, next) => AttendanceController.getAllLogs(req, res, next));
router.get('/stats', authenticateToken, authorize('admin'), (req, res, next) => AttendanceController.getAttendanceStats(req, res, next));
router.delete('/:id', authenticateToken, authorize('admin'), (req, res, next) => AttendanceController.deleteAttendance(req, res, next));

module.exports = router;
