import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import rateLimit from 'express-rate-limit';
import { imageUpload } from '../middleware/upload.js';
import * as c from '../controllers/auth.controller.js';

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many login attempts. Please try again in 15 minutes.' } });

const r = Router();
r.post('/login', loginLimiter, validate(c.loginSchema), h(c.login));
r.get('/me', authenticate, h(c.me));
r.post('/logout', authenticate, h(c.logout));
r.put('/password', authenticate, validate(c.passwordSchema), h(c.changePassword));
r.get('/profile', authenticate, h(c.myProfile));
r.put('/profile', authenticate, validate(c.profileSchema), h(c.updateMyProfile));
r.post('/profile/photo', authenticate, imageUpload, h(c.updateMyPhoto));
export default r;
