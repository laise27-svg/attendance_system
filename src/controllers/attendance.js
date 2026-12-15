const { Attendance, User } = require('../models');
const { sequelize } = require('../config/database');
const FaceRecognitionService = require('../services/faceRecognition');
const ResponseUtil = require('../utils/response');
const { Op } = require('sequelize');

const FACE_THRESHOLD = 0.55;
const VALID_METHODS = ['face', 'fingerprint', 'card'];
const METHOD_LABEL = { face: 'Pengenalan Wajah', fingerprint: 'Sidik Jari', card: 'Kartu RFID' };

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatTimeWIB(date) {
  return new Date(date).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Jakarta'
  });
}

function normalizeCardUid(raw) {
  return String(raw || '').trim().toUpperCase();
}

function parseJsonColumn(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (_) {
      return null;
    }
  }
  return value;
}

class AttendanceController {
  async identifyAndRecord(req, res, next) {
    try {
      const { method, verificationData, deviceId } = req.body;

      if (!method || !VALID_METHODS.includes(method)) {
        return ResponseUtil.error(res, 'Metode absensi tidak valid', 400);
      }

      if (verificationData === undefined || verificationData === null || verificationData === '') {
        return ResponseUtil.error(res, 'Data verifikasi diperlukan', 400);
      }

      if (method === 'fingerprint') {
        return ResponseUtil.error(
          res,
          'Metode sidik jari belum tersedia pada versi ini. Gunakan pengenalan wajah.',
          501
        );
      }

      let user = null;
      let verificationResult = null;

      if (method === 'face') {
        const descriptor = FaceRecognitionService.parseDescriptor(verificationData);
        if (!descriptor || descriptor.length !== 128 || descriptor.some(n => !Number.isFinite(n))) {
          return ResponseUtil.error(res, 'Data wajah tidak valid (butuh 128 angka)', 400);
        }

        const allUsers = await User.findAll({
          where: { isActive: true },
          attributes: ['id', 'name', 'username', 'faceData']
        });

        const candidates = [];
        for (const u of allUsers) {
          const faceData = parseJsonColumn(u.faceData);
          if (faceData && Array.isArray(faceData.descriptor)) {
            candidates.push({ user: u, descriptor: faceData.descriptor });
          }
        }

        if (candidates.length === 0) {
          return ResponseUtil.error(res, 'Belum ada karyawan dengan data wajah terdaftar.', 404);
        }

        const matchResult = FaceRecognitionService.findBestMatch(descriptor, candidates, FACE_THRESHOLD);
        if (!matchResult.success) {
          return ResponseUtil.error(res, 'Wajah tidak cocok dengan data karyawan manapun.', 401);
        }

        user = matchResult.match.user;
        verificationResult = {
          success: true,
          confidence: matchResult.match.confidence,
          distance: matchResult.match.distance,
          match: true
        };
      }

      if (method === 'card') {
        const uid = normalizeCardUid(verificationData);
        if (uid.length < 4) {
          return ResponseUtil.error(res, 'UID kartu tidak valid', 400);
        }

        const cardUsers = await User.findAll({
          where: { isActive: true, cardData: { [Op.ne]: null } },
          attributes: ['id', 'name', 'username', 'cardData']
        });

        for (const u of cardUsers) {
          const cardData = parseJsonColumn(u.cardData);
          if (cardData && normalizeCardUid(cardData.cardUid) === uid) {
            user = u;
            verificationResult = { success: true, confidence: 100, cardUid: uid };
            break;
          }
        }

        if (!user) {
          return ResponseUtil.error(res, 'Kartu belum terdaftar pada sistem.', 401);
        }
      }

      if (!user) {
        return ResponseUtil.error(res, 'Identitas tidak dikenali.', 401);
      }

      // Satu presensi per karyawan per hari
      const todayRecord = await Attendance.findOne({
        where: {
          userId: user.id,
          createdAt: { [Op.gte]: startOfToday() }
        },
        order: [['createdAt', 'ASC']]
      });

      if (todayRecord) {
        return ResponseUtil.success(
          res,
          `Halo ${user.name}, presensi Anda sudah tercatat hari ini pukul ${formatTimeWIB(todayRecord.createdAt)} WIB.`,
          {
            id: todayRecord.id,
            userId: user.id,
            userName: user.name,
            username: user.username,
            method: todayRecord.method,
            deviceId: todayRecord.deviceId,
            timestamp: todayRecord.createdAt,
            status: todayRecord.status,
            alreadyAttended: true,
            verification: verificationResult
          },
          200
        );
      }

      const attendance = await Attendance.create({
        userId: user.id,
        method,
        deviceId: deviceId || 'KIOSK_TERMINAL_01',
        verificationData: verificationResult,
        status: 'present'
      });

      return ResponseUtil.success(res, 'Presensi berhasil dicatat!', {
        id: attendance.id,
        userId: user.id,
        userName: user.name,
        username: user.username,
        method: attendance.method,
        deviceId: attendance.deviceId,
        timestamp: attendance.createdAt,
        status: attendance.status,
        alreadyAttended: false,
        verification: verificationResult
      }, 201);
    } catch (error) {
      next(error);
    }
  }

  async recordAttendance(req, res, next) {
    try {
      const { userId, username, method, deviceId, verificationData, notes } = req.body;
      const activeMethod = method || 'face';

      if (!VALID_METHODS.includes(activeMethod)) {
        return ResponseUtil.error(res, `Metode ${activeMethod} tidak valid`, 400);
      }

      if (activeMethod === 'fingerprint') {
        return ResponseUtil.error(res, 'Metode sidik jari belum tersedia pada versi ini.', 501);
      }

      let user;
      if (userId) {
        user = await User.findByPk(userId);
      } else if (username) {
        user = await User.findOne({ where: { username } });
      } else if (req.user) {
        user = req.user;
      }

      if (!user || !user.isActive) {
        return ResponseUtil.error(res, 'Karyawan tidak ditemukan atau tidak aktif.', 404);
      }

      let verificationResult;

      if (activeMethod === 'face') {
        const faceData = parseJsonColumn(user.faceData);
        if (!faceData || !faceData.descriptor) {
          return ResponseUtil.error(res, 'Karyawan ini belum mendaftarkan wajah.', 400);
        }
        verificationResult = await FaceRecognitionService.verifyFace(user.id, verificationData, faceData.descriptor, FACE_THRESHOLD);
        if (!verificationResult.success) {
          return ResponseUtil.error(res, verificationResult.reason || 'Verifikasi wajah gagal.', 401);
        }
      } else {
        const cardData = parseJsonColumn(user.cardData);
        if (!cardData || !cardData.cardUid) {
          return ResponseUtil.error(res, 'Karyawan ini belum mendaftarkan kartu.', 400);
        }
        const submitted = normalizeCardUid(verificationData);
        if (!submitted || submitted !== normalizeCardUid(cardData.cardUid)) {
          return ResponseUtil.error(res, 'UID kartu tidak cocok dengan kartu yang terdaftar.', 401);
        }
        verificationResult = { success: true, confidence: 100, cardUid: submitted };
      }

      const todayRecord = await Attendance.findOne({
        where: {
          userId: user.id,
          createdAt: { [Op.gte]: startOfToday() }
        },
        order: [['createdAt', 'ASC']]
      });

      if (todayRecord) {
        return ResponseUtil.success(
          res,
          `Presensi Anda sudah tercatat hari ini pukul ${formatTimeWIB(todayRecord.createdAt)} WIB.`,
          {
            id: todayRecord.id,
            userId: user.id,
            userName: user.name,
            username: user.username,
            method: todayRecord.method,
            deviceId: todayRecord.deviceId,
            timestamp: todayRecord.createdAt,
            status: todayRecord.status,
            alreadyAttended: true,
            verification: verificationResult
          }
        );
      }

      const attendance = await Attendance.create({
        userId: user.id,
        method: activeMethod,
        deviceId: deviceId || 'KIOSK_TERMINAL_01',
        verificationData: verificationResult,
        notes: notes || null,
        status: 'present'
      });

      return ResponseUtil.success(res, 'Presensi berhasil dicatat!', {
        id: attendance.id,
        userId: user.id,
        userName: user.name,
        username: user.username,
        method: attendance.method,
        deviceId: attendance.deviceId,
        timestamp: attendance.createdAt,
        status: attendance.status,
        alreadyAttended: false,
        verification: verificationResult
      }, 201);
    } catch (error) {
      next(error);
    }
  }

  async getRecentLogs(req, res, next) {
    try {
      const rawLimit = parseInt(req.query.limit || '15', 10);
      const limit = Math.min(Math.max(Number.isNaN(rawLimit) ? 15 : rawLimit, 1), 100);

      const logs = await Attendance.findAll({
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'username']
        }],
        order: [['createdAt', 'DESC']],
        limit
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
        const start = new Date(startDate);
        const end = new Date(endDate);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
          return ResponseUtil.error(res, 'Format tanggal tidak valid', 400);
        }
        whereClause.createdAt = { [Op.gte]: start, [Op.lte]: end };
      }
      if (method) {
        if (!VALID_METHODS.includes(method)) {
          return ResponseUtil.error(res, 'Metode absensi tidak valid', 400);
        }
        whereClause.method = method;
      }

      const attendances = await Attendance.findAll({
        where: whereClause,
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'username']
        }],
        order: [['createdAt', 'DESC']],
        limit: 500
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
        const start = new Date(startDate);
        const end = new Date(endDate);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
          return ResponseUtil.error(res, 'Format tanggal tidak valid', 400);
        }
        whereClause.createdAt = { [Op.gte]: start, [Op.lte]: end };
      }

      const attendances = await Attendance.findAll({
        where: whereClause,
        order: [['createdAt', 'DESC']],
        limit: 500
      });

      return ResponseUtil.success(res, 'Data absensi perangkat berhasil diambil', attendances);
    } catch (error) {
      next(error);
    }
  }

  async getAttendanceStats(req, res, next) {
    try {
      const { startDate, endDate } = req.query;

      const whereClause = { createdAt: { [Op.gte]: startOfToday() } };
      if (startDate && endDate) {
        const start = new Date(startDate);
        const end = new Date(endDate);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
          return ResponseUtil.error(res, 'Format tanggal tidak valid', 400);
        }
        whereClause.createdAt = { [Op.gte]: start, [Op.lte]: end };
      }

      const byMethod = await Attendance.findAll({
        attributes: [
          'method',
          [sequelize.fn('COUNT', sequelize.col('id')), 'count']
        ],
        where: whereClause,
        group: ['method'],
        raw: true
      });

      const total = await Attendance.count({ where: whereClause });
      const totalEmployees = await User.count({ where: { isActive: true } });

      return ResponseUtil.success(res, 'Statistik absensi berhasil diambil', {
        byMethod,
        total,
        totalEmployees,
        notPresent: Math.max(totalEmployees - total, 0)
      });
    } catch (error) {
      next(error);
    }
  }

  async getAllLogs(req, res, next) {
    try {
      const rawLimit = parseInt(req.query.limit || '500', 10);
      const rawOffset = parseInt(req.query.offset || '0', 10);
      const limit = Math.min(Math.max(Number.isNaN(rawLimit) ? 500 : rawLimit, 1), 2000);
      const offset = Math.max(Number.isNaN(rawOffset) ? 0 : rawOffset, 0);

      const { count, rows } = await Attendance.findAndCountAll({
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'username', 'email']
        }],
        order: [['createdAt', 'DESC']],
        limit,
        offset
      });

      res.set('X-Total-Count', String(count));
      return ResponseUtil.success(res, 'Seluruh riwayat absensi berhasil diambil', {
        total: count,
        limit,
        offset,
        items: rows
      });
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
