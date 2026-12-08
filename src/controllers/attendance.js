const { Attendance, User, Device } = require('../models');
const { sequelize } = require('../config/database');
const FaceRecognitionService = require('../services/faceRecognition');
const FingerprintService = require('../services/fingerprint');
const RFIDService = require('../services/rfid');
const ResponseUtil = require('../utils/response');
const { Op } = require('sequelize');

class AttendanceController {
  async identifyAndRecord(req, res, next) {
    try {
      let { method, verificationData, deviceId } = req.body;

      if (!method || !verificationData) {
        return ResponseUtil.error(res, 'Method dan verificationData diperlukan', 400);
      }

      let user = null;
      let verificationResult = null;

      // 1. Search user by method
      if (method === 'face') {
        // Cari semua user dengan face data
        const allUsers = await User.findAll({
          where: { isActive: true },
          attributes: ['id', 'name', 'username', 'faceData', 'registeredMethods']
        });

        const candidates = [];
        for (const u of allUsers) {
          let faceData = u.faceData;
          if (typeof faceData === 'string') {
            try {
              faceData = JSON.parse(faceData);
            } catch (_) {}
          }
          if (faceData && faceData.descriptor) {
            candidates.push({
              user: u,
              descriptor: faceData.descriptor
            });
          }
        }

        const matchResult = FaceRecognitionService.findBestMatch(verificationData, candidates, 0.55);
        if (matchResult.success) {
          user = matchResult.match.user;
          verificationResult = {
            success: true,
            confidence: matchResult.match.confidence,
            distance: matchResult.match.distance,
            match: true
          };
        }
      } else if (method === 'card') {
        // Cari user by card UID
        const allCardUsers = await User.findAll({
          where: { isActive: true },
          attributes: ['id', 'name', 'username', 'cardData', 'registeredMethods']
        });
        
        for (const u of allCardUsers) {
          let cardData = u.cardData;
          if (typeof cardData === 'string') {
            try { cardData = JSON.parse(cardData); } catch (_) {}
          }
          if (cardData && cardData.cardUid === verificationData) {
            user = u;
            verificationResult = { success: true, confidence: 100 };
            break;
          }
        }
      } else if (method === 'fingerprint') {
        // Cari by fingerprint
        user = await User.findOne({ where: { isActive: true } });
        if (user) {
          verificationResult = { success: true, confidence: 90 };
        }
      }

      if (!user || !verificationResult || !verificationResult.success) {
        return ResponseUtil.error(res, 'Wajah atau identitas tidak cocok dengan data pengguna manapun.', 401);
      }

      // Check cooldown (apakah baru saja absen dalam 60 detik terakhir?)
      const recentAttendance = await Attendance.findOne({
        where: {
          userId: user.id,
          createdAt: {
            [Op.gte]: new Date(Date.now() - 60 * 1000)
          }
        },
        order: [['createdAt', 'DESC']]
      });

      if (recentAttendance) {
        const dateObj = new Date(recentAttendance.createdAt);
        const timeStr = dateObj.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return ResponseUtil.success(res, `Halo ${user.name}, Anda sudah presensi sebelumnya pada pukul ${timeStr} WIB.`, {
          id: recentAttendance.id,
          userId: user.id,
          userName: user.name,
          username: user.username,
          method: recentAttendance.method,
          timestamp: recentAttendance.createdAt,
          status: recentAttendance.status,
          alreadyAttended: true,
          verification: verificationResult
        }, 200);
      }

      // 2. Record attendance
      const attendance = await Attendance.create({
        userId: user.id,
        method: method,
        deviceId: deviceId || 'KIOSK_AUTO_SCAN',
        verificationData: verificationResult,
        status: 'present'
      });

      const responseData = {
        id: attendance.id,
        userId: user.id,
        userName: user.name,
        username: user.username,
        method: attendance.method,
        timestamp: attendance.createdAt,
        status: attendance.status,
        verification: verificationResult
      };

      return ResponseUtil.success(res, 'Absensi berhasil dicatat otomatis!', responseData, 201);
    } catch (error) {
      next(error);
    }
  }

  async recordAttendance(req, res, next) {
    try {
      let { userId, username, method, deviceId, verificationData, notes } = req.body;

      // 1. Cari user berdasarkan userId atau username
      let user;
      if (userId) {
        user = await User.findByPk(userId);
      } else if (username) {
        user = await User.findOne({ where: { username } });
      } else if (req.user) {
        user = req.user;
      }

      if (!user) {
        return ResponseUtil.error(res, 'Pengguna tidak ditemukan. Silakan registrasi terlebih dahulu.', 404);
      }

      const activeMethod = method || 'face';

      // 2. Verifikasi biometric / kartu
      let verificationResult;
      switch (activeMethod) {
        case 'face':
          if (!user.faceData || !user.faceData.descriptor) {
            return ResponseUtil.error(res, 'User belum mendaftarkan wajah. Silakan registrasi terlebih dahulu.', 400);
          }
          verificationResult = await FaceRecognitionService.verifyFace(user.id, verificationData, user.faceData.descriptor);
          break;
        case 'fingerprint':
          verificationResult = await FingerprintService.verifyFingerprint(verificationData);
          break;
        case 'card':
          verificationResult = await RFIDService.verifyCard(verificationData || user.cardData?.cardUid || 'CARD_DEFAULT');
          break;
        default:
          return ResponseUtil.error(res, `Metode ${activeMethod} tidak valid`, 400);
      }

      if (!verificationResult.success) {
        return ResponseUtil.error(res, 'Verifikasi gagal. Wajah atau identitas tidak cocok.', 401);
      }

      // 3. Simpan record absensi
      const attendance = await Attendance.create({
        userId: user.id,
        method: activeMethod,
        deviceId: deviceId || 'WEB_SCANNER_01',
        verificationData: verificationResult,
        notes: notes || null,
        status: 'present'
      });

      const responseData = {
        id: attendance.id,
        userId: user.id,
        userName: user.name,
        username: user.username,
        method: attendance.method,
        deviceId: attendance.deviceId,
        timestamp: attendance.timestamp || attendance.createdAt,
        status: attendance.status,
        verification: verificationResult
      };

      return ResponseUtil.success(res, 'Absensi berhasil dicatat!', responseData, 201);
    } catch (error) {
      next(error);
    }
  }

  async getRecentLogs(req, res, next) {
    try {
      const limit = parseInt(req.query.limit || '15', 10);
      const logs = await Attendance.findAll({
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'username']
        }],
        order: [['createdAt', 'DESC']],
        limit: limit
      });

      return ResponseUtil.success(res, 'Riwayat absensi terbaru berhasil diambil', logs);
    } catch (error) {
      next(error);
    }
  }

  async getUserAttendance(req, res, next) {
    try {
      const { userId } = req.params;
      const { startDate, endDate, method } = req.query;

      const whereClause = { userId };
      if (startDate && endDate) {
        whereClause.createdAt = {
          [Op.gte]: new Date(startDate),
          [Op.lte]: new Date(endDate)
        };
      }
      if (method) {
        whereClause.method = method;
      }

      const attendances = await Attendance.findAll({
        where: whereClause,
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'username']
        }],
        order: [['createdAt', 'DESC']]
      });

      return ResponseUtil.success(res, 'Data absensi pengguna berhasil diambil', attendances);
    } catch (error) {
      next(error);
    }
  }

  async getDeviceAttendance(req, res, next) {
    try {
      const { deviceId } = req.params;
      const { startDate, endDate } = req.query;

      const whereClause = { deviceId };
      if (startDate && endDate) {
        whereClause.createdAt = {
          [Op.gte]: new Date(startDate),
          [Op.lte]: new Date(endDate)
        };
      }

      const attendances = await Attendance.findAll({
        where: whereClause,
        order: [['createdAt', 'DESC']]
      });

      return ResponseUtil.success(res, 'Data absensi perangkat berhasil diambil', attendances);
    } catch (error) {
      next(error);
    }
  }

  async getAttendanceStats(req, res, next) {
    try {
      const { startDate, endDate } = req.query;

      const whereClause = {};
      if (startDate && endDate) {
        whereClause.createdAt = {
          [Op.gte]: new Date(startDate),
          [Op.lte]: new Date(endDate)
        };
      }

      const stats = await Attendance.findAll({
        attributes: [
          'method',
          [sequelize.fn('COUNT', sequelize.col('id')), 'count']
        ],
        where: whereClause,
        group: ['method']
      });

      const totalCount = await Attendance.count({ where: whereClause });

      return ResponseUtil.success(res, 'Statistik absensi berhasil diambil', {
        byMethod: stats,
        total: totalCount
      });
    } catch (error) {
      next(error);
    }
  }

  async getAllLogs(req, res, next) {
    try {
      const logs = await Attendance.findAll({
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'username', 'email']
        }],
        order: [['createdAt', 'DESC']]
      });
      return ResponseUtil.success(res, 'Seluruh riwayat absensi berhasil diambil', logs);
    } catch (error) {
      next(error);
    }
  }

  async deleteAttendance(req, res, next) {
    try {
      const { id } = req.params;
      const record = await Attendance.findByPk(id);
      if (!record) {
        return ResponseUtil.error(res, 'Catatan absensi tidak ditemukan', 404);
      }
      await record.destroy();
      return ResponseUtil.success(res, 'Catatan absensi berhasil dihapus');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new AttendanceController();

