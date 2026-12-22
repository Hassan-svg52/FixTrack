import * as vehicleService from '../services/vehicle.service.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { createVehicleSchema, listVehiclesQuery, plateParams, updateVehicleSchema } from '../validators/vehicle.validators.js';

export const list = handler({ query: listVehiclesQuery }, ({ user, query }) => vehicleService.listVehicles(user, query));

export const create = handler({ body: createVehicleSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { vehicle: await vehicleService.createVehicle(user, body) };
});

export const get = handler({ params: idParams }, async ({ user, params }) => {
  const vehicle = await vehicleService.getVehicleOrThrow(user, params.id);
  await vehicle.populate(user.role === 'customer' ? [] : [{ path: 'ownerId', select: 'name phone email' }]);
  return { vehicle };
});

export const update = handler({ params: idParams, body: updateVehicleSchema }, async ({ user, params, body }) => ({
  vehicle: await vehicleService.updateVehicle(user, params.id, body),
}));

export const archive = handler({ params: idParams }, async ({ user, params }) => {
  await vehicleService.archiveVehicle(user, params.id);
  return { message: 'Vehicle removed.' };
});

export const history = handler({ params: idParams }, async ({ user, params }) => {
  const vehicle = await vehicleService.getVehicleOrThrow(user, params.id);
  return { vehicle, history: await vehicleService.vehicleHistory(vehicle._id) };
});

export const lookup = handler({ params: plateParams }, ({ user, params }) => vehicleService.lookupByPlate(user.shopId, params.plate));
