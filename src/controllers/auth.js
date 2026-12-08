const { User } = require('../models');
const ResponseUtil = require('../utils/response');
const FaceRecognitionService = require('../services/faceRecognition');
const FingerprintService = require('../services/fingerprint');
const RFIDService = require('../services/rfid');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');

class AuthController {
  async register(req, res, next) {
    try {
      const { name, username, email, password, registeredMethods, faceDescriptor, cardUid, fingerprintData } = req.body;

      if (!name || !username) {
        return ResponseUtil.error(res, 'Nama dan username wajib diisi', 400);
      }

      const existingUser = await User.findOne({
        where: {
          [Op.or]: [
            { username: username },
            ...(email ? [{ email: email }] : [])
          ]
        }
      });

      if (existingUser) {
        return ResponseUtil.error(res, 'Username atau email sudah digunakan', 400);
      }

      let parsedMethods = registeredMethods || ['face'];
      if (typeof parsedMethods === 'string') {
        try {
          parsedMethods = JSON.parse(parsedMethods);
        } catch (_) {
          parsedMethods = [parsedMethods];
        }
      }

      // Process biometric data
      let faceDataObj = null;
      if (faceDescriptor && parsedMethods.includes('face')) {
        faceDataObj = await FaceRecognitionService.registerFace(username, faceDescriptor);
      }

      let cardDataObj = null;
      if (cardUid && parsedMethods.includes('card')) {
        cardDataObj = await RFIDService.registerCard(username, cardUid);
      }

      let fpDataObj = null;
      if (fingerprintData && parsedMethods.includes('fingerprint')) {
        fpDataObj = await FingerprintService.registerFingerprint(username, fingerprintData);
      }

      const user = await User.create({
        name,
        username,
        email: email || `${username}@attendance.local`,
        password: password || '123456',
        registeredMethods: parsedMethods,
        faceData: faceDataObj,
        cardData: cardDataObj,
        fingerprintData: fpDataObj
      });

      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role },
        process.env.JWT_SECRET || 'super_secret_jwt_key_attendance_system_2026',
        { expiresIn: '24h' }
      );

      const userResponse = {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        registeredMethods: user.registeredMethods,
        token: token,
        createdAt: user.createdAt
      };

      return ResponseUtil.success(res, 'Pengguna berhasil didaftarkan', userResponse, 201);
    } catch (error) {
      next(error);
    }
  }

  async login(req, res, next) {
    try {
      const { username, password, adminOnly } = req.body;

      if (!username) {
        return ResponseUtil.error(res, 'Username wajib diisi', 400);
      }

      if (adminOnly && !password) {
        return ResponseUtil.error(res, 'Password wajib diisi', 400);
      }

      const user = await User.findOne({ where: { username } });
      if (!user || !user.isActive) {
        return ResponseUtil.error(res, 'Pengguna tidak ditemukan atau tidak aktif', 404);
      }

      // Jika password disertakan atau adminOnly, verifikasi password
      if (password || adminOnly) {
        const isValidPassword = await user.matchPassword(password || '');
        if (!isValidPassword) {
          return ResponseUtil.error(res, 'Username atau password salah', 401);
        }
      }

      if (adminOnly && user.role !== 'admin') {
        return ResponseUtil.error(res, 'Akses ditolak. Akun ini bukan admin.', 403);
      }

      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role },
        process.env.JWT_SECRET || 'super_secret_jwt_key_attendance_system_2026',
        { expiresIn: '24h' }
      );

      user.lastLogin = new Date();
      await user.save();

      const userResponse = {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        registeredMethods: user.registeredMethods,
        token: token
      };

      return ResponseUtil.success(res, 'Login berhasil', userResponse);
    } catch (error) {
      next(error);
    }
  }

  async getCurrentUser(req, res, next) {
    try {
      const user = await User.findByPk(req.user.id, {
        attributes: { exclude: ['password'] }
      });
      return ResponseUtil.success(res, 'Data pengguna berhasil diambil', user);
    } catch (error) {
      next(error);
    }
  }

  async getAllUsers(req, res, next) {
    try {
      const users = await User.findAll({
        attributes: ['id', 'name', 'username', 'email', 'role', 'registeredMethods', 'faceData', 'isActive', 'createdAt', 'lastLogin'],
        order: [['createdAt', 'DESC']]
      });

      const sanitizedUsers = users.map(u => ({
        id: u.id,
        name: u.name,
        username: u.username,
        email: u.email,
        role: u.role,
        registeredMethods: u.registeredMethods,
        hasFace: !!(u.faceData && u.faceData.descriptor),
        isActive: u.isActive,
        createdAt: u.createdAt,
        lastLogin: u.lastLogin
      }));

      return ResponseUtil.success(res, 'Daftar pengguna berhasil diambil', sanitizedUsers);
    } catch (error) {
      next(error);
    }
  }

  async deleteUser(req, res, next) {
    try {
      const { id } = req.params;
      const user = await User.findByPk(id);
      if (!user) {
        return ResponseUtil.error(res, 'Pengguna tidak ditemukan', 404);
      }

      const { Attendance } = require('../models');
      await Attendance.destroy({ where: { userId: id } });
      await user.destroy();

      return ResponseUtil.success(res, `Pengguna "${user.name}" beserta riwayatnya berhasil dihapus.`);
    } catch (error) {
      next(error);
    }
  }

  async logout(req, res, next) {
    try {
      return ResponseUtil.success(res, 'Logout berhasil');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new AuthController();

