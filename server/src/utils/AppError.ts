export type FieldErrors = Record<string, string>;

/**
 * Operational error that is safe to show to the client. Anything that is not an
 * AppError is treated as an unexpected failure and reported generically.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = 'ERROR',
    public readonly fields?: FieldErrors,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message: string, fields?: FieldErrors) {
    return new AppError(400, message, 'BAD_REQUEST', fields);
  }
  static validation(fields: FieldErrors, message = 'Please correct the highlighted fields.') {
    return new AppError(422, message, 'VALIDATION_ERROR', fields);
  }
  static unauthorized(message = 'Please sign in to continue.') {
    return new AppError(401, message, 'UNAUTHORIZED');
  }
  static forbidden(message = 'You do not have permission to perform this action.') {
    return new AppError(403, message, 'FORBIDDEN');
  }
  static notFound(entity = 'Resource') {
    return new AppError(404, `${entity} not found.`, 'NOT_FOUND');
  }
  static conflict(message: string, code = 'CONFLICT', fields?: FieldErrors) {
    return new AppError(409, message, code, fields);
  }
  static tooMany(message = 'Too many requests. Please try again later.') {
    return new AppError(429, message, 'RATE_LIMITED');
  }
}
