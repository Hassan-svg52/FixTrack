import * as inv from '../services/inventory.service.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { adjustStockSchema, createPartSchema, listPartsQuery, reorderSchema, topUsedQuery, updatePartSchema } from '../validators/inventory.validators.js';

export const list = handler({ query: listPartsQuery }, ({ user, query }) => inv.listParts(user, query));
export const get = handler({ params: idParams }, ({ user, params }) => inv.getPart(user, params.id));
export const create = handler({ body: createPartSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { part: await inv.createPart(user, body) };
});
export const update = handler({ params: idParams, body: updatePartSchema }, async ({ user, params, body }) => ({ part: await inv.updatePart(user, params.id, body) }));
export const adjust = handler({ params: idParams, body: adjustStockSchema }, async ({ user, params, body }) => ({ part: await inv.adjustStock(user, params.id, body) }));
export const lowStock = handler({}, ({ user }) => inv.lowStockSummary(user.shopId));
export const topUsed = handler({ query: topUsedQuery }, async ({ user, query }) => ({ items: await inv.topUsedParts(user.shopId, query), from: query.from, to: query.to }));
export const reorder = handler({ params: idParams, body: reorderSchema }, async ({ user, params, body, res }) => {
  res.status(201);
  return { request: await inv.requestReorder(user, params.id, body) };
});
