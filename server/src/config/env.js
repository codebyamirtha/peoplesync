import dotenv from 'dotenv';
dotenv.config();

const required = ['DB_HOST', 'DB_USER', 'DB_NAME', 'JWT_SECRET'];
export const missingConfig = required.filter((k) => !process.env[k]);
const missing = missingConfig;
// On Vercel the serverless entry (api/index.js) reports missing settings as a 503 instead of crashing
if (missing.length && process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  console.error(`[config] Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173,http://127.0.0.1:5500,http://localhost:5500')
    .split(',')
    .map((u) => u.trim().replace(/\/$/, ''))
    .filter(Boolean),
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
    ssl: String(process.env.DB_SSL || 'false') === 'true',
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  },
  timezone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
  defaultEmployeePassword: process.env.DEFAULT_EMPLOYEE_PASSWORD || 'Welcome@123',
};

export const isProd = env.nodeEnv === 'production';
export const cloudinaryEnabled = Boolean(
  env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret,
);
