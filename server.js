require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase, sequelize } = require('./src/config/database');

process.on('unhandledRejection', (reason, promise) => {
  console.error('[fatal] Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[fatal] Uncaught Exception:', error);
});

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// Static frontend
app.use(express.static(path.join(__dirname, 'public')));
app.get('/face-test.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'face-test.html'));
});

// Health check endpoint
app.get('/api/health', async (req, res) => {
  let dbStatus = 'disconnected';
  try {
    await sequelize.authenticate();
    dbStatus = 'connected';
  } catch (_) {
    dbStatus = 'disconnected';
  }

  res.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    database: dbStatus
  });
});

// API Routes
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/attendance', require('./src/routes/attendance'));
app.use('/api/devices', require('./src/routes/device'));

// 404 untuk semua endpoint /api yang tidak dikenal
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan' });
});

// Global Error Handler (harus paling akhir)
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  if (err.name === 'SequelizeValidationError') {
    status = 400;
    message = (err.errors && err.errors[0] && err.errors[0].message) || 'Data tidak valid';
  } else if (err.name === 'SequelizeUniqueConstraintError') {
    status = 409;
    message = 'Data sudah digunakan (duplikat)';
  } else if (err.name === 'SequelizeForeignKeyConstraintError') {
    status = 409;
    message = 'Data masih terhubung dengan catatan lain';
  } else if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
  }

  res.status(status).json({
    success: false,
    message
  });
});

// Start Server
app.listen(PORT, async () => {
  console.log(`[server] Server absensi berjalan di http://localhost:${PORT}`);
  console.log(`[server] Buka browser di http://localhost:${PORT}`);
  try {
    const success = await initDatabase();
    if (!success) {
      console.error('[db] Inisialisasi database gagal. Periksa koneksi MySQL.');
    }
  } catch (err) {
    console.error('[db] Error saat inisialisasi database:', err);
  }
});
