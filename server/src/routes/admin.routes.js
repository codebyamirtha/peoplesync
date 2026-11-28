import { Router } from "express";
import { asyncHandler as h } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requirePermission as can } from "../middleware/auth.js";
import * as c from '../controllers/admin.controller.js';

export const settingsRoutes = Router()
  .get('/company', authenticate, h(c.getSettings))
  .put('/company', authenticate, can('settings.manage'), validate(c.settingsSchema), h(c.updateSettings));

export const userRoutes = Router()
  .use(authenticate, can('users.manage'))
  .get('/', h(c.listUsers))
  .patch('/:id', validate(c.userUpdateSchema), h(c.updateUser))
  .post('/:id/reset-password', h(c.resetPassword));

export const roleRoutes = Router()
  .use(authenticate, can('roles.manage'))
  .get('/', h(c.listRoles))
  .put('/:id/permissions', validate(c.rolePermSchema), h(c.updateRolePermissions));

export const notificationRoutes = Router()
  .use(authenticate)
  .get('/', h(c.listNotifications))
  .patch('/read-all', h(c.markAllRead))
  .patch('/:id/read', h(c.markNotificationRead));
