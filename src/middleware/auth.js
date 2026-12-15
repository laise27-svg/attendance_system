const jwt = require('jsonwebtoken');
const { User } = require('../models');
const ResponseUtil = require('../utils/response');

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_attendance_system_2026';

function extractToken(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) return null;
  const [scheme, value] = authHeader.split(' ');
  if (!value || !/^Bearer$/i.test(scheme)) return null;
  return value.trim();
}

const authenticateToken = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return ResponseUtil.error(res, 'Akses token diperlukan', 401);
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findByPk(decoded.id);

    if (!user || !user.isActive) {
      return ResponseUtil.error(res, 'Pengguna tidak ditemukan atau tidak aktif', 401);
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return ResponseUtil.error(res, 'Sesi kedaluwarsa. Silakan login kembali.', 401);
    }
    if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
      return ResponseUtil.error(res, 'Token tidak valid', 401);
    }
    next(error);
  }
};

// Middleware opsional untuk endpoint yang bisa diakses publik atau dengan token
const optionalAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (token) {
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = await User.findByPk(decoded.id);
      if (user && user.isActive) {
        req.user = user;
      }
    }
  } catch (_) {
    // Token tidak valid pada endpoint opsional diabaikan
  }
  next();
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return ResponseUtil.error(res, 'Hak akses tidak mencukupi', 403);
    }
    next();
  };
};

module.exports = {
  authenticateToken,
  optionalAuth,
  authorize
};
