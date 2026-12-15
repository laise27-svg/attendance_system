const express = require('express');
const router = express.Router();
const AuthController = require('../controllers/auth');
const { authenticateToken, authorize } = require('../middleware/auth');

// Public (kiosk) routes
router.post('/register', (req, res, next) => AuthController.register(req, res, next));
router.post('/login', (req, res, next) => AuthController.login(req, res, next));

// Admin only
router.get('/users', authenticateToken, authorize('admin'), (req, res, next) => AuthController.getAllUsers(req, res, next));
router.delete('/users/:id', authenticateToken, authorize('admin'), (req, res, next) => AuthController.deleteUser(req, res, next));

// Authenticated
router.get('/me', authenticateToken, (req, res, next) => AuthController.getCurrentUser(req, res, next));
router.post('/change-password', authenticateToken, (req, res, next) => AuthController.changePassword(req, res, next));
router.post('/logout', authenticateToken, (req, res, next) => AuthController.logout(req, res, next));

module.exports = router;
