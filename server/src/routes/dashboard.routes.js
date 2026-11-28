import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import * as c from '../controllers/dashboard.controller.js';
import * as rep from '../controllers/reports.controller.js';
import { globalSearch } from '../controllers/search.controller.js';

export const dashboardRoutes = Router()
  .get('/', authenticate, can('dashboard.view_org'), h(c.orgDashboard))
  .get('/me', authenticate, h(c.myDashboard));

export const reportRoutes = Router()
  .get('/', authenticate, can('reports.view'), validate(rep.reportSchema, 'query'), h(rep.report))
  .get('/export', authenticate, can('reports.view'), validate(rep.reportSchema, 'query'), h(rep.exportReport))
  .get('/forecast', authenticate, can('reports.view'), validate(rep.forecastSchema, 'query'), h(rep.forecast));

export const searchRoutes = Router().get('/', authenticate, h(globalSearch));
