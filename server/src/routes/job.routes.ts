import { Router } from 'express';
import * as c from '../controllers/job.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { photoUpload } from '../middleware/upload.js';

export const jobRouter = Router();
jobRouter.use(authenticate);

jobRouter.get('/', c.list); // scoped per role (FR-7.2, NFR-2.5)
jobRouter.post('/', authorize('admin'), c.create); // FR-4.1
jobRouter.get('/:id', c.get); // FR-5.3
jobRouter.patch('/:id', authorize('admin'), c.update);
jobRouter.post('/:id/transition', authorize('admin', 'mechanic'), c.transition); // FR-4.2/4.4
jobRouter.put('/:id/mechanics', authorize('admin'), c.assign); // FR-7.1
jobRouter.put('/:id/dvi', authorize('admin', 'mechanic'), c.dvi); // FR-4.5
jobRouter.post('/:id/notes', authorize('admin', 'mechanic'), c.addNote); // FR-4.6
jobRouter.post('/:id/photos', authorize('admin', 'mechanic'), photoUpload, c.addPhotos); // FR-4.6
jobRouter.delete('/:id/photos/:photoId', authorize('admin', 'mechanic'), c.removePhoto);
jobRouter.get('/:id/estimates', c.listEstimates);
jobRouter.post('/:id/estimates', authorize('admin', 'mechanic'), c.createEstimate); // FR-6.1/6.5
