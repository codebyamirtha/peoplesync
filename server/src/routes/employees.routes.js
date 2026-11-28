import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import { imageUpload } from '../middleware/upload.js';
import * as c from '../controllers/employees.controller.js';

const r = Router();
r.use(authenticate);
r.get('/options', h(c.employeeOptions));
r.get('/org-chart', h(c.orgChart));
r.get('/', can('employees.view_all', 'employees.view_team'), validate(c.listSchema, 'query'), h(c.listEmployees));
r.get('/:id', h(c.getEmployee)); // scope enforced in controller (self / team / all)
r.post('/', can('employees.manage'), validate(c.employeeSchema), h(c.createEmployee));
r.put('/:id', can('employees.manage'), validate(c.employeeSchema), h(c.updateEmployee));
r.delete('/:id', can('employees.manage'), h(c.deleteEmployee));
r.post('/:id/photo', can('employees.manage'), imageUpload, h(c.uploadPhoto));
export default r;
