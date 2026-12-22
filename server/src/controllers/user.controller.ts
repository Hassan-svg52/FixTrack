import { z } from 'zod';
import * as userService from '../services/user.service.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { createCustomerSchema, createMechanicSchema, globalSearchQuery, listCustomersQuery, updateStaffSchema } from '../validators/user.validators.js';

export const createMechanic = handler({ body: createMechanicSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { mechanic: await userService.createMechanic(user.shopId, user._id, body) };
});

export const listMechanics = handler({ query: z.object({ all: z.enum(['true', 'false']).optional() }) }, async ({ user, query }) => ({
  mechanics: await userService.listMechanicsWithWorkload(user.shopId, user.role === 'admin' && query.all === 'true'),
}));

export const updateMechanic = handler({ params: idParams, body: updateStaffSchema }, async ({ user, params, body }) => ({
  mechanic: await userService.updateStaff(user.shopId, params.id, body),
}));

export const listCustomers = handler({ query: listCustomersQuery }, ({ user, query }) => userService.listCustomers(user.shopId, query));

export const getCustomer = handler({ params: idParams }, ({ user, params }) => userService.getCustomer(user.shopId, params.id));

export const createCustomer = handler({ body: createCustomerSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { customer: await userService.createCustomer(user.shopId, user._id, body) };
});

export const search = handler({ query: globalSearchQuery }, ({ user, query }) => userService.globalSearch(user.shopId, query.q));
