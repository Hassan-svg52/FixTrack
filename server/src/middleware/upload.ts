import multer from 'multer';
import { env } from '../config/env.js';
import { ALLOWED_IMAGE_TYPES } from '../services/storage.service.js';
import { AppError } from '../utils/AppError.js';

/** FR-4.6 — in-memory multer; files are signature-checked before being stored. */
export const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 6 },
  fileFilter(_req, file, cb) {
    if (ALLOWED_IMAGE_TYPES[file.mimetype]) return cb(null, true);
    cb(AppError.validation({ photos: 'Only JPEG, PNG or WebP images are allowed' }));
  },
}).array('photos', 6);
