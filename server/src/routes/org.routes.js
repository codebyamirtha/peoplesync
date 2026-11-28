import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import * as c from '../controllers/org.controller.js';

const crud = (path, list, schema, create, update, remove) => {
  const r = Router();
  r.use(authenticate);
  r.get('/', h(list));
  r.post('/', can('org.manage'), validate(schema), h(create));
  r.put('/:id', can('org.manage'), validate(schema), h(update));
  r.delete('/:id', can('org.manage'), h(remove));
  return r;
};

export const departmentRoutes = crud('departments', c.listDepartments, c.departmentSchema, c.createDepartment, c.updateDepartment, c.deleteDepartment);
export const designationRoutes = crud('designations', c.listDesignations, c.designationSchema, c.createDesignation, c.updateDesignation, c.deleteDesignation);
export const shiftRoutes = crud('shifts', c.listShifts, c.shiftSchema, c.createShift, c.updateShift, c.deleteShift);
export const eventRoutes = crud('events', c.listEvents, c.eventSchema, c.createEvent, c.updateEvent, c.deleteEvent);
export const officeRoutes = crud('offices', c.listOffices, c.officeSchema, c.createOffice, c.updateOffice, c.deleteOffice);
