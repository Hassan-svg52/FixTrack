import type { NextFunction, Request, Response } from 'express';
import { resolveUserFromToken } from '../services/token.service.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import type { Role } from '../utils/constants.js';

/** NFR-2.2 — every protected route verifies the JWT before any DB work. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(AppError.unauthorized());
  try {
    req.user = await resolveUserFromToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

/** FR-1.3 — role-based access control. */
export function authorize(...roles: Role[]) {
  const guard = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!roles.includes(req.user.role)) return next(AppError.forbidden());
    next();
  };
  // Read by the OpenAPI generator to document which roles may call a route.
  return Object.assign(guard, { roles });
}

export function requireUser(req: Request): AuthUser {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
}
