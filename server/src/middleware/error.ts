import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { AppError, type FieldErrors } from '../utils/AppError.js';
import { zodToFields } from '../utils/validate.js';

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, `Route ${req.method} ${req.originalUrl.split('?')[0]} not found.`, 'ROUTE_NOT_FOUND'));
}

const DUP_FIELD_LABELS: Record<string, string> = {
  email: 'An account with this email already exists.',
  plateNormalized: 'A vehicle with this number plate is already registered.',
  sku: 'A part with this SKU already exists.',
  jobCardId: 'A record already exists for this job card.',
  appointmentId: 'This appointment has already been converted to a job card.',
  slug: 'An item with this name already exists.',
};

/** Translates any thrown error into a consistent, user-readable JSON response (NFR-3.3, NFR-4.2). */
 
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let appErr: AppError;

  if (err instanceof AppError) {
    appErr = err;
  } else if (err instanceof ZodError) {
    appErr = AppError.validation(zodToFields(err));
  } else if (err instanceof mongoose.Error.ValidationError) {
    const fields: FieldErrors = {};
    for (const [k, v] of Object.entries(err.errors)) fields[k] = v.message;
    appErr = AppError.validation(fields);
  } else if (err instanceof mongoose.Error.CastError) {
    appErr = AppError.badRequest(`Invalid value for "${err.path}".`);
  } else if (isDuplicateKey(err)) {
    const field = Object.keys(err.keyPattern ?? err.keyValue ?? {}).find((k) => k !== 'shopId') ?? 'value';
    const msg = DUP_FIELD_LABELS[field] ?? 'This record already exists.';
    appErr = AppError.conflict(msg, 'DUPLICATE', { [field === 'plateNormalized' ? 'plateNumber' : field]: msg });
  } else if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each photo must be smaller than the upload limit.' : `Upload failed: ${err.message}`;
    appErr = AppError.badRequest(msg);
  } else if (isBodyParseError(err)) {
    appErr = AppError.badRequest(err.type === 'entity.too.large' ? 'Request body is too large.' : 'Malformed JSON in request body.');
  } else {
    logger.error({ err, reqId: req.requestId, url: req.originalUrl }, 'Unhandled error');
    appErr = new AppError(500, 'Something went wrong on our side. Please try again.', 'INTERNAL_ERROR');
  }

  if (appErr.status >= 500 && err instanceof AppError) logger.error({ err, reqId: req.requestId }, appErr.message);

  res.status(appErr.status).json({
    error: {
      message: appErr.message,
      code: appErr.code,
      ...(appErr.fields ? { fields: appErr.fields } : {}),
      requestId: req.requestId,
    },
  });
}

function isDuplicateKey(err: unknown): err is { code: number; keyPattern?: Record<string, unknown>; keyValue?: Record<string, unknown> } {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

function isBodyParseError(err: unknown): err is { type: string } {
  return typeof err === 'object' && err !== null && typeof (err as { type?: unknown }).type === 'string' && 'status' in err;
}
