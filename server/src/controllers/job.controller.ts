import * as estimateService from '../services/estimate.service.js';
import * as jobService from '../services/jobcard.service.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { createEstimateSchema } from '../validators/estimate.validators.js';
import {
  assignSchema,
  createJobSchema,
  dviSchema,
  listJobsQuery,
  noteSchema,
  photoBodySchema,
  photoParams,
  transitionSchema,
  updateJobSchema,
} from '../validators/job.validators.js';

export const list = handler({ query: listJobsQuery }, ({ user, query }) => jobService.listJobs(user, query));

export const create = handler({ body: createJobSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { job: await jobService.createJobCard(jobService.actorFrom(user), body) };
});

export const get = handler({ params: idParams }, ({ user, params }) => jobService.getJobDetail(user, params.id));

export const update = handler({ params: idParams, body: updateJobSchema }, async ({ user, params, body }) => ({
  job: await jobService.updateJobDetails(user, params.id, body),
}));

export const transition = handler({ params: idParams, body: transitionSchema }, async ({ user, params, body }) => {
  await jobService.loadJob(user, params.id); // scope check before the state machine
  const job = await jobService.transitionJob(jobService.actorFrom(user), params.id, body.to, body.note);
  return { job };
});

export const assign = handler({ params: idParams, body: assignSchema }, async ({ user, params, body }) => ({
  job: await jobService.assignMechanics(user, params.id, body.mechanicIds),
}));

export const dvi = handler({ params: idParams, body: dviSchema }, async ({ user, params, body }) => ({
  dviChecklist: await jobService.updateDvi(user, params.id, body.items),
}));

export const addNote = handler({ params: idParams, body: noteSchema }, async ({ user, params, body, res }) => {
  res.status(201);
  return { note: await jobService.addNote(user, params.id, body.body, body.internal) };
});

export const addPhotos = handler({ params: idParams, body: photoBodySchema }, async ({ user, params, body, req, res }) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  res.status(201);
  return { photos: await jobService.addPhotos(user, params.id, files, body.caption) };
});

export const removePhoto = handler({ params: photoParams }, async ({ user, params }) => {
  await jobService.removePhoto(user, params.id, params.photoId);
  return { message: 'Photo removed.' };
});

export const listEstimates = handler({ params: idParams }, async ({ user, params }) => ({ estimates: await estimateService.listForJob(user, params.id) }));

export const createEstimate = handler({ params: idParams, body: createEstimateSchema }, async ({ user, params, body, res }) => {
  res.status(201);
  return { estimate: await estimateService.createEstimate(user, params.id, body) };
});
