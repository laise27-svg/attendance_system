const { User, Attendance } = require('../models');
const ResponseUtil = require('../utils/response');
const FaceRecognitionService = require('../services/faceRecognition');
const FingerprintService = require('../services/fingerprint');
const RFIDService = require('../services/rfid');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_attendance_system_2026';

class AuthController {
  async register(req, res, next) {
    try {
      const { name, username, email, password, registeredMethods, faceDescriptor, cardUid, fingerprintData } = req.body;

      if (!name || !username) {
        return ResponseUtil.error(res, 'Nama dan username wajib diisi', 400);
      }

      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
        return ResponseUtil.error(res, 'Username hanya boleh huruf, angka, titik, garis bawah, atau strip (3-32 karakter)', 400);
      }

      if (password && String(password).length < 6) {
        return ResponseUtil.error(res, 'Kata sandi minimal 6 karakter', 400);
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
      parsedMethods = [...new Set(parsedMethods)].filter(m => ['face', 'fingerprint', 'card'].includes(m));
      if (parsedMethods.length === 0) {
        return ResponseUtil.error(res, 'Pilih minimal satu metode absensi yang valid', 400);
      }

      // Proses data biometrik
      let faceDataObj = null;
      if (parsedMethods.includes('face')) {
        if (!faceDescriptor) {
          return ResponseUtil.error(res, 'Data wajah wajib direkam untuk metode pengenalan wajah', 400);
        }
        faceDataObj = await FaceRecognitionService.registerFace(username, faceDescriptor);
      }

      let cardDataObj = null;
      if (cardUid) {
        const normalized = String(cardUid).trim().toUpperCase();
        const cardOwners = await User.findAll({
          where: { cardData: { [Op.ne]: null } },
          attributes: ['id', 'name', 'cardData']
        });
        const duplicate = cardOwners.find(u => {
          let data = u.cardData;
          if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (_) { return false; }
          }
          return data && String(data.cardUid || '').trim().toUpperCase() === normalized;
        });
        if (duplicate) {
          return ResponseUtil.error(res, `UID kartu sudah dipakai karyawan lain (${duplicate.name})`, 409);
        }
        cardDataObj = await RFIDService.registerCard(username, normalized);
      }

      let fpDataObj = null;
      if (fingerprintData) {
        fpDataObj = await FingerprintService.registerFingerprint(username, fingerprintData);
      }

      const user = await User.create({
        name,
        username,
        email: email || `${username}@attendance.local`,
        password: password || '123456',
        role: 'user',
        registeredMethods: parsedMethods,
        faceData: faceDataObj,
        cardData: cardDataObj,
        fingerprintData: fpDataObj
      });

      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role },
        JWT_SECRET,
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

      return ResponseUtil.success(res, 'Karyawan berhasil didaftarkan', userResponse, 201);
    } catch (error) {
      next(error);
    }
  }

  async login(req, res, next) {
    try {
      const { username, password, adminOnly } = req.body;

      if (!username || !password) {
        return ResponseUtil.error(res, 'Username dan kata sandi wajib diisi', 400);
      }

      const user = await User.findOne({ where: { username } });
      if (!user || !user.isActive) {
        return ResponseUtil.error(res, 'Username atau kata sandi salah', 401);
      }

      const isValidPassword = await user.matchPassword(password);
      if (!isValidPassword) {
        return ResponseUtil.error(res, 'Username atau kata sandi salah', 401);
      }

      if (adminOnly && user.role !== 'admin') {
        return ResponseUtil.error(res, 'Akses ditolak. Akun ini bukan admin.', 403);
      }

      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role },
        JWT_SECRET,
        { expiresIn: '12h' }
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

  async changePassword(req, res, next) {
    try {
      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        return ResponseUtil.error(res, 'Kata sandi lama dan baru wajib diisi', 400);
      }
      if (String(newPassword).length < 6) {
        return ResponseUtil.error(res, 'Kata sandi baru minimal 6 karakter', 400);
      }

      const user = await User.findByPk(req.user.id);
      if (!user) {
        return ResponseUtil.error(res, 'Pengguna tidak ditemukan', 404);
      }

      const valid = await user.matchPassword(currentPassword);
      if (!valid) {
        return ResponseUtil.error(res, 'Kata sandi lama salah', 401);
      }

      user.password = newPassword;
      await user.save();

      return ResponseUtil.success(res, 'Kata sandi berhasil diperbarui');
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
        attributes: ['id', 'name', 'username', 'email', 'role', 'registeredMethods', 'faceData', 'cardData', 'isActive', 'createdAt', 'lastLogin'],
        order: [['createdAt', 'DESC']]
      });

      const sanitizedUsers = users.map(u => {
        let cardData = u.cardData;
        if (typeof cardData === 'string') {
          try { cardData = JSON.parse(cardData); } catch (_) { cardData = null; }
        }
        return {
          id: u.id,
          name: u.name,
          username: u.username,
          email: u.email,
          role: u.role,
          registeredMethods: u.registeredMethods || [],
          hasFace: !!(u.faceData && u.faceData.descriptor),
          hasCard: !!(cardData && cardData.cardUid),
          isActive: u.isActive,
          createdAt: u.createdAt,
          lastLogin: u.lastLogin
        };
      });

      return ResponseUtil.success(res, 'Daftar pengguna berhasil diambil', sanitizedUsers);
    } catch (error) {
      next(error);
    }
  }

  async deleteUser(req, res, next) {
    try {
      const { id } = req.params;

      if (String(req.user.id) === String(id)) {
        return ResponseUtil.error(res, 'Anda tidak dapat menghapus akun sendiri', 400);
      }

      const user = await User.findByPk(id);
      if (!user) {
        return ResponseUtil.error(res, 'Pengguna tidak ditemukan', 404);
      }

      const attendanceCount = await Attendance.count({ where: { userId: user.id } });
      await Attendance.destroy({ where: { userId: user.id } });
      await user.destroy();

      return ResponseUtil.success(res, `Karyawan "${user.name}" beserta ${attendanceCount} riwayat presensinya berhasil dihapus.`);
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
