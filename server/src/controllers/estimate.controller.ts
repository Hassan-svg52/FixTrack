import * as estimateService from '../services/estimate.service.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { decideSchema, lineParams, updateEstimateSchema } from '../validators/estimate.validators.js';

export const update = handler({ params: idParams, body: updateEstimateSchema }, async ({ user, params, body }) => ({
  estimate: await estimateService.updateEstimate(user, params.id, body),
}));
export const send = handler({ params: idParams }, async ({ user, params }) => ({ estimate: await estimateService.sendEstimate(user, params.id) }));
export const decide = handler({ params: idParams, body: decideSchema }, async ({ user, params, body }) => ({
  estimate: await estimateService.decideEstimate(user, params.id, body),
}));
export const usePart = handler({ params: lineParams }, ({ user, params }) => estimateService.confirmPartUsage(user, params.id, params.lineId));
export const remove = handler({ params: idParams }, async ({ user, params }) => {
  await estimateService.deleteDraft(user, params.id);
  return { message: 'Draft deleted.' };
});
