import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodError, ZodType, z } from 'zod';
import type { AuthUser } from '../types.js';
import { AppError, type FieldErrors } from './AppError.js';

export function zodToFields(err: ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of err.issues) {
    const key = issue.path.map(String).join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

type Out<T> = T extends ZodType ? z.output<T> : Record<string, never>;

export interface Ctx<S extends Schemas> {
  req: Request;
  res: Response;
  body: Out<S['body']>;
  query: Out<S['query']>;
  params: Out<S['params']>;
  /** Authenticated user; throws 401 if the route is unauthenticated. */
  user: AuthUser;
}

/**
 * Wraps a controller: validates body/query/params with Zod (422 with per-field
 * messages on failure — NFR-2.3/NFR-3.2), forwards any thrown error to the
 * central error handler (NFR-4.2) and JSON-serialises the returned value.
 */
export function handler<S extends Schemas>(schemas: S, fn: (ctx: Ctx<S>) => Promise<unknown> | unknown): RequestHandler & { schemas: S } {
  const wrapped = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const fields: FieldErrors = {};
      const parse = (schema: ZodType | undefined, input: unknown) => {
        if (!schema) return {};
        const r = schema.safeParse(input ?? {});
        if (r.success) return r.data;
        Object.assign(fields, zodToFields(r.error));
        return undefined;
      };
      const body = parse(schemas.body, req.body);
      const query = parse(schemas.query, req.query);
      const params = parse(schemas.params, req.params);
      if (Object.keys(fields).length) throw AppError.validation(fields);

      const ctx = {
        req,
        res,
        body,
        query,
        params,
        get user() {
          if (!req.user) throw AppError.unauthorized();
          return req.user;
        },
      } as Ctx<S>;

      const result = await fn(ctx);
      if (!res.headersSent && result !== undefined) res.json(result);
      else if (!res.headersSent) res.status(204).end();
    } catch (err) {
      next(err);
    }
  };
  // Exposed so the OpenAPI document is generated from the same schemas that validate requests.
  return Object.assign(wrapped, { schemas });
}
