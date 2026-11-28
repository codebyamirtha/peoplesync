import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import * as c from '../controllers/attendsure.controller.js';

const r = Router();
r.use(authenticate);
r.get('/overview', can('attendance.corrections.approve'), h(c.overview));
r.get('/exceptions', validate(c.exceptionListSchema, 'query'), h(c.listExceptions)); // scoped: own / team / all
r.patch('/exceptions/:id', can('attendance.corrections.approve'), validate(c.exceptionActionSchema), h(c.actOnException));
r.post('/scan', can('attendance.corrections.approve'), h(c.runScan));
r.get('/corrections', validate(c.correctionListSchema, 'query'), h(c.listCorrections));
r.post('/corrections', validate(c.correctionSchema), h(c.submitCorrection));
r.patch('/corrections/:id/review', can('attendance.corrections.approve'), validate(c.reviewSchema), h(c.reviewCorrection));
r.patch('/corrections/:id/cancel', h(c.cancelCorrection));
r.get('/audit', can('attendance.audit.view'), validate(c.auditListSchema, 'query'), h(c.auditTrail));
export default r;
