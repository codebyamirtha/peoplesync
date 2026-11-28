import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import * as c from '../controllers/attendance.controller.js';

const r = Router();
r.use(authenticate);
// Self-service (server clock only — employees cannot set their own times)
r.get('/me/today', h(c.myToday));
r.post('/check-in', validate(c.checkInSchema), h(c.checkIn));
r.post('/check-out', h(c.checkOut));
// History (scope: own / team / all)
r.get('/history', validate(c.historySchema, 'query'), h(c.history));
r.get('/export', validate(c.historySchema, 'query'), h(c.exportHistory));
r.get('/:id/audit', h(c.recordAudit));
// HR / manager marking — requires explicit permission
r.get('/sheet', can('attendance.mark'), validate(c.sheetSchema, 'query'), h(c.dailySheet));
r.post('/', can('attendance.mark'), validate(c.markSchema), h(c.markAttendance));
r.post('/bulk', can('attendance.mark'), validate(c.bulkSchema), h(c.bulkMark));
r.put('/:id', can('attendance.mark'), validate(c.updateSchema), h(c.updateAttendance));
r.delete('/:id', can('attendance.delete'), h(c.deleteAttendance));
export default r;
