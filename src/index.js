const express = require('express');
const cors = require('cors');
const path = require('path');
const dns = require('dns');
const net = require('net');
require('dotenv').config();

// Prefer the working IPv4 route for Neon on networks that advertise IPv6
// without having a usable IPv6 route.
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}
if (net.setDefaultAutoSelectFamily) {
  net.setDefaultAutoSelectFamily(false);
}

// นำเข้า Routes หลัก
const authRoutes = require('./routes/authRoutes');
const busRoutes = require('./routes/busRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const adminRoutes = require('./routes/adminRoutes');
const routeRoutes = require('./routes/routeRoutes');
const fleetBusRoutes = require('./routes/fleetBusRoutes');
const passengerRoutes = require('./routes/passengerRoutes');
const db = require('./config/db');

// 🟢 1. นำเข้า userRoutes (สำหรับรองรับ /api/users)
let userRoutes;
try {
  userRoutes = require('./routes/userRoutes');
} catch (e) {
  console.warn("⚠️ Warning: ./routes/userRoutes not found.");
}

// 🟢 2. นำเข้า tripRoutes (สำหรับรองรับ /api/trips)
let tripRoutes;
try {
  tripRoutes = require('./routes/tripRoutes');
} catch (e) {
  console.warn("⚠️ Warning: ./routes/tripRoutes not found. Falling back to busRoutes.");
}

// 🟢 3. นำเข้า employeeRoutes
let employeeRoutes;
try {
  employeeRoutes = require('./routes/employeeRoutes');
} catch (e) {
  console.warn("⚠️ Warning: ./routes/employeeRoutes not found.");
}

const app = express();

// 🟢 ปรับแต่ง CORS ให้เสถียรยิ่งขึ้น รองรับทั้ง Vite, Next.js, React
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:8080', // ปรับรองรับพอร์ต 8080 ของ Vite ตาม config
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:8080',
  process.env.CLIENT_URL
].filter(Boolean);

app.use(cors({
  origin: function (origin, callback) {
    // ยอมรับ Request ที่ไม่มี origin (เช่น Postman, Mobile App) หรือ Origin ที่อยู่ใน whitelist
    if (!origin || allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      callback(null, true); // สั่งอนุญาตเพื่อความสะดวกในการ dev ผ่าน Ngrok/IP อื่นๆ
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'ngrok-skip-browser-warning']
}));

// 🟢 ข้าม ngrok Interstitial Page - ส่ง header นี้กลับเพื่อให้ LINE LIFF / Browser ผ่านได้เลย
app.use((req, res, next) => {
  res.setHeader('ngrok-skip-browser-warning', 'true');
  next();
});

// Middlewares สำหรับจัดการ JSON และ Form Data
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// เปิด Static Directory สำหรับไฟล์อัปโหลด (เช่น สลิปโอนเงิน / รูปโปรไฟล์)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health Check Route
app.get('/', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: 'Bus Booking API Server is running smoothly!',
    timestamp: new Date()
  });
});

// API Endpoints Main Routes
app.use('/api/auth', authRoutes);
app.use('/api/bus', busRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/routes', routeRoutes);
app.use('/api/buses', fleetBusRoutes);
app.use('/api/passengers', passengerRoutes);

// 🟢 แมป Route /api/users
if (userRoutes) {
  app.use('/api/users', userRoutes);
} else {
  console.warn("❌ Warning: /api/users endpoints will not work properly because userRoutes is missing.");
}

// 🟢 แมป Route /api/trips (ถ้าไม่มี tripRoutes ให้ชี้ไปที่ busRoutes แทน)
if (tripRoutes) {
  app.use('/api/trips', tripRoutes);
} else {
  app.use('/api/trips', busRoutes);
}

// 🟢 แมป Route /api/employees
if (employeeRoutes) {
  app.use('/api/employees', employeeRoutes);
}

// 🟢 แมป Route /api/notifications/:id/read
const userController = require('./controllers/userController');
app.patch('/api/notifications/:id/read', userController.markNotificationAsRead);
app.post('/api/notifications/:id/read', userController.markNotificationAsRead);

// 404 Route Handler
app.use((req, res, next) => {
  res.status(404).json({
    status: 'error',
    message: `Cannot ${req.method} ${req.originalUrl} - Route not found`
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Error:', err.stack || err);
  res.status(err.status || 500).json({
    status: 'error',
    message: err.message || 'Internal Server Error'
  });
});

const PORT = process.env.PORT || 5000;
async function startServer() {
  app.listen(PORT, () => {
  console.log(`=================================`);
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`=================================`);
  });

  // Schema setup must not block the HTTP server. A temporary database outage
  // should be recoverable without restarting the backend.
  try {
    await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(30)');
    await db.query(`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash CHAR(64) NOT NULL UNIQUE,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('Database schema initialization completed.');
  } catch (error) {
    console.error('Database schema initialization failed:', error);
    if (error?.errors) {
      console.error('Database connection attempts:', error.errors.map((item) => ({
        code: item.code,
        message: item.message,
        address: item.address,
        port: item.port,
      })));
    }
  }
}

startServer();
