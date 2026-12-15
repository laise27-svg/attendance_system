const { Sequelize } = require('sequelize');
const mysql = require('mysql2/promise');
require('dotenv').config();

const dbName = process.env.DB_NAME || 'attendance_db';
const dbUser = process.env.DB_USER || 'root';
const dbPassword = process.env.DB_PASSWORD || '';
const dbHost = process.env.DB_HOST || 'localhost';
const dbPort = parseInt(process.env.DB_PORT || '3306', 10);

const sequelize = new Sequelize(dbName, dbUser, dbPassword, {
  host: dbHost,
  port: dbPort,
  dialect: 'mysql',
  logging: false,
  define: {
    timestamps: true,
    underscored: true
  }
});

/**
 * Buat akun admin bawaan bila belum ada satu pun admin.
 * Password wajib diganti setelah login pertama.
 */
async function seedDefaultAdmin() {
  // require di dalam fungsi untuk menghindari circular dependency models <-> config
  const { User } = require('../models');

  const adminCount = await User.count({ where: { role: 'admin' } });
  if (adminCount > 0) return;

  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';

  await User.create({
    name: 'Administrator',
    username,
    email: `${username}@attendance.local`,
    password,
    role: 'admin',
    registeredMethods: [],
    isActive: true
  });

  console.log(`[seed] Akun admin bawaan dibuat: ${username} / ${password}`);
  console.log('[seed] Segera ganti kata sandi admin setelah login pertama.');
}

async function initDatabase() {
  try {
    // 1. Pastikan database MySQL dibuat terlebih dahulu jika belum ada
    const connection = await mysql.createConnection({
      host: dbHost,
      port: dbPort,
      user: dbUser,
      password: dbPassword
    });
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\`;`);
    await connection.end();

    // 2. Autentikasi dan sinkronisasi tabel Sequelize
    await sequelize.authenticate();
    console.log('[db] Database authenticated');
    await sequelize.sync({ alter: false });
    console.log('[db] MySQL terhubung dan tabel tersinkron.');

    await seedDefaultAdmin();
    return true;
  } catch (error) {
    console.warn('[db] Gagal terhubung ke MySQL:', error.message);
    console.warn('[db] Tip: Jika memakai Laragon/XAMPP, pastikan service MySQL sudah jalan.');
    return false;
  }
}

module.exports = { sequelize, initDatabase };
