import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import * as c from '../controllers/leaves.controller.js';

const r = Router();
r.use(authenticate);
r.get('/types', h(c.leaveTypes));
r.get('/balance', h(c.balance));
r.get('/', validate(c.listSchema, 'query'), h(c.listLeaves));
r.post('/', validate(c.applySchema), h(c.applyLeave));
r.patch('/:id/review', can('leave.approve'), validate(c.reviewSchema), h(c.reviewLeave));
r.patch('/:id/cancel', h(c.cancelLeave));
export default r;
