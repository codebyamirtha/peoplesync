import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { env, isProd } from './config/env.js';
import { pool } from './config/db.js';
import { photoStorage } from './config/cloudinary.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import { ApiError } from './utils/ApiError.js';
import authRoutes from './routes/auth.routes.js';
import employeeRoutes from './routes/employees.routes.js';
import attendanceRoutes from './routes/attendance.routes.js';
import attendSureRoutes from './routes/attendsure.routes.js';
import leaveRoutes from './routes/leaves.routes.js';
import { dashboardRoutes, reportRoutes, searchRoutes } from './routes/dashboard.routes.js';
import { departmentRoutes, designationRoutes, shiftRoutes, eventRoutes, officeRoutes } from './routes/org.routes.js';
import { settingsRoutes, userRoutes, roleRoutes, notificationRoutes } from './routes/admin.routes.js';
import { authenticate } from './middleware/auth.js';
import { validate } from './middleware/validate.js';
import { asyncHandler } from './utils/asyncHandler.js';
import { liveEvents, liveSchema } from './controllers/live.controller.js';

const app = express();
app.set('trust proxy', 1); // behind the host's proxy (Vercel / Render): correct req.ip / protocol

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
  origin(origin, cb) {
    // Allow same-origin tools (curl/Postman), configured URLs, and Vercel preview URLs of the same project
    if (!origin || env.clientUrls.includes(origin) || env.clientUrls.some((u) => u.includes('*') && new RegExp(`^${u.replace(/\./g, '\\.').replace('*', '.*')}$`).test(origin))) return cb(null, true);
    cb(ApiError.forbidden(`Origin ${origin} is not allowed to use this API`)); // a clean 403, not a 500

  },
  credentials: true,
  exposedHeaders: ['Content-Disposition'],
}));
app.use(compression());
app.use(express.json({ limit: '1mb' }));
if (env.nodeEnv !== 'test') app.use(morgan(isProd ? 'combined' : 'dev'));
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false }));
app.use('/uploads', express.static(path.resolve('uploads'), { maxAge: '7d' }));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ success: true, status: 'ok', database: 'connected', photos: photoStorage, time: new Date().toISOString() });
  } catch (e) {
    res.status(503).json({ success: false, status: 'degraded', database: 'unreachable' });
  }
});
app.get('/', (req, res) => res.json({ name: 'PeopleSync API', version: '1.0.0', docs: '/api/health' }));

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/attendsure', attendSureRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/designations', designationRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/offices', officeRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/users', userRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/search', searchRoutes);
app.get('/api/live/events', authenticate, validate(liveSchema, 'query'), asyncHandler(liveEvents));

app.use(notFound);
app.use(errorHandler);

export default app;
