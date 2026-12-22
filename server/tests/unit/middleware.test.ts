import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import mongoose, { Types } from 'mongoose';
import multer from 'multer';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { authenticate, authorize, requireUser } from '../../src/middleware/auth.js';
import { errorHandler, notFound } from '../../src/middleware/error.js';
import { requestContext } from '../../src/middleware/requestId.js';
import { sanitizeBody } from '../../src/middleware/sanitize.js';
import { AppError } from '../../src/utils/AppError.js';
import { handler } from '../../src/utils/validate.js';

/** Minimal Express response double that records status, headers and body. */
function mockRes() {
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    headersSent: false,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(b: unknown) {
      res.body = b;
      res.headersSent = true;
      return res;
    },
    end() {
      res.headersSent = true;
      return res;
    },
    setHeader(k: string, v: string) {
      res.headers[k.toLowerCase()] = v;
    },
  });
  return res;
}
type MockRes = ReturnType<typeof mockRes>;
const req = (over: Partial<Request> = {}) => ({ headers: {}, method: 'GET', originalUrl: '/api/x', requestId: 'req-123456', ...over }) as Request;
const run = (err: unknown, r = req()) => {
  const res = mockRes();
  errorHandler(err, r, res as unknown as Response, vi.fn());
  return res;
};
const errorBody = (res: MockRes) => (res.body as { error: { message: string; code: string; fields?: Record<string, string>; requestId: string } }).error;

describe('errorHandler (NFR-3.3 / NFR-4.2)', () => {
  it('passes AppErrors through with their status, code and fields', () => {
    const res = run(AppError.validation({ email: 'Bad' }));
    expect(res.statusCode).toBe(422);
    expect(errorBody(res)).toEqual({ message: 'Please correct the highlighted fields.', code: 'VALIDATION_ERROR', fields: { email: 'Bad' }, requestId: 'req-123456' });
  });

  it('turns a ZodError into 422 with per-field messages', () => {
    const r = z.object({ age: z.number().min(18, 'Too young') }).safeParse({ age: 3 });
    const res = run(r.error);
    expect(res.statusCode).toBe(422);
    expect(errorBody(res).fields).toEqual({ age: 'Too young' });
  });

  it('turns a Mongoose ValidationError into 422', async () => {
    const doc = new (mongoose.model('UnitTestThing', new mongoose.Schema({ name: { type: String, required: [true, 'Name needed'] } })))();
    const err = await doc.validate().catch((e: unknown) => e);
    const res = run(err);
    expect(res.statusCode).toBe(422);
    expect(errorBody(res).fields).toEqual({ name: 'Name needed' });
  });

  it('turns a CastError into 400 naming the field', () => {
    const res = run(new mongoose.Error.CastError('ObjectId', 'zzz', '_id'));
    expect(res.statusCode).toBe(400);
    expect(errorBody(res).message).toBe('Invalid value for "_id".');
  });

  it('maps duplicate-key errors to 409 on a friendly field name', () => {
    const res = run({ code: 11000, keyPattern: { shopId: 1, plateNormalized: 1 } });
    expect(res.statusCode).toBe(409);
    expect(errorBody(res)).toMatchObject({ code: 'DUPLICATE', fields: { plateNumber: 'A vehicle with this number plate is already registered.' } });
  });

  it('explains oversized uploads and malformed JSON as 400s', () => {
    expect(errorBody(run(new multer.MulterError('LIMIT_FILE_SIZE'))).message).toMatch(/smaller than the upload limit/);
    expect(errorBody(run({ type: 'entity.parse.failed', status: 400 })).message).toBe('Malformed JSON in request body.');
    expect(errorBody(run({ type: 'entity.too.large', status: 413 })).message).toBe('Request body is too large.');
  });

  it('never leaks internals for unexpected errors', () => {
    const res = run(new Error('connection string mongodb://user:secret@host failed'));
    expect(res.statusCode).toBe(500);
    expect(errorBody(res)).toEqual({ message: 'Something went wrong on our side. Please try again.', code: 'INTERNAL_ERROR', requestId: 'req-123456' });
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });

  it('reports unknown routes as JSON 404s without the query string', () => {
    const next = vi.fn();
    notFound(req({ method: 'DELETE', originalUrl: '/api/nope?token=abc' }), mockRes() as unknown as Response, next);
    const err = next.mock.calls[0]![0] as AppError;
    expect(err.status).toBe(404);
    expect(err.code).toBe('ROUTE_NOT_FOUND');
    expect(err.message).toBe('Route DELETE /api/nope not found.');
  });
});

describe('sanitizeBody (NoSQL injection defence, NFR-2.3)', () => {
  it('drops $-operators, dotted keys and prototype keys at any depth', () => {
    const r = req({ body: JSON.parse('{"email":{"$ne":null},"a.b":1,"__proto__":{"admin":true},"nested":[{"$where":"1","ok":2}],"keep":"x"}') });
    sanitizeBody(r, mockRes() as unknown as Response, vi.fn());
    expect(r.body).toEqual({ email: {}, nested: [{ ok: 2 }], keep: 'x' });
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
  });

  it('leaves primitives and missing bodies alone', () => {
    const r = req({ body: undefined });
    const next = vi.fn();
    sanitizeBody(r, mockRes() as unknown as Response, next);
    expect(r.body).toBeUndefined();
    expect(next).toHaveBeenCalledOnce();
  });
});

describe('auth guards (FR-1.3)', () => {
  const user = (role: 'customer' | 'mechanic' | 'admin') => ({ role, _id: new Types.ObjectId() }) as Request['user'];
  const call = (mw: (r: Request, s: Response, n: NextFunction) => unknown, r: Request) => {
    const next = vi.fn();
    mw(r, mockRes() as unknown as Response, next);
    return next.mock.calls[0]?.[0] as AppError | undefined;
  };

  it('authorize: 401 without a user, 403 for the wrong role, passes for an allowed role', () => {
    const guard = authorize('admin', 'mechanic');
    expect(call(guard, req())?.status).toBe(401);
    expect(call(guard, req({ user: user('customer') }))?.status).toBe(403);
    expect(call(guard, req({ user: user('mechanic') }))).toBeUndefined();
    expect(guard.roles).toEqual(['admin', 'mechanic']);
  });

  it('authenticate: rejects missing or non-Bearer headers before any lookup', async () => {
    for (const authorization of [undefined, '', 'Basic abc', 'Bearer', 'Bearer ']) {
      const next = vi.fn();
      await authenticate(req({ headers: { authorization } }), mockRes() as unknown as Response, next);
      expect((next.mock.calls[0]![0] as AppError).status, String(authorization)).toBe(401);
    }
  });

  it('requireUser throws 401 when unauthenticated', () => {
    expect(() => requireUser(req())).toThrow(AppError);
  });
});

describe('requestContext', () => {
  it('reuses a well-formed incoming X-Request-Id and echoes it', () => {
    const r = req({ headers: { 'x-request-id': 'abc-123-XYZ' }, requestId: undefined });
    const res = mockRes();
    requestContext(r, res as unknown as Response, vi.fn());
    expect(r.requestId).toBe('abc-123-XYZ');
    expect(res.headers['x-request-id']).toBe('abc-123-XYZ');
  });

  it('replaces a malicious or malformed id with a UUID', () => {
    const r = req({ headers: { 'x-request-id': 'bad id\r\nSet-Cookie: x' }, requestId: undefined });
    requestContext(r, mockRes() as unknown as Response, vi.fn());
    expect(r.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('handler() validation wrapper', () => {
  const schemas = { body: z.object({ name: z.string().min(2, 'Name too short') }), query: z.object({ page: z.coerce.number().int().min(1, 'Bad page') }) };

  it('collects body and query errors into one 422', async () => {
    const next = vi.fn();
    await handler(schemas, () => 'never')(req({ body: { name: 'a' }, query: { page: '0' } as never }), mockRes() as unknown as Response, next);
    const err = next.mock.calls[0]![0] as AppError;
    expect(err.status).toBe(422);
    expect(err.fields).toEqual({ name: 'Name too short', page: 'Bad page' });
  });

  it('passes parsed, coerced values to the controller and serialises the result', async () => {
    const res = mockRes();
    await handler(schemas, ({ body, query }) => ({ body, query }))(req({ body: { name: 'Ali' }, query: { page: '2' } as never }), res as unknown as Response, vi.fn());
    expect(res.body).toEqual({ body: { name: 'Ali' }, query: { page: 2 } });
  });

  it('answers 204 when the controller returns nothing', async () => {
    const res = mockRes();
    await handler({}, () => undefined)(req(), res as unknown as Response, vi.fn());
    expect(res.statusCode).toBe(204);
  });

  it('forwards thrown errors and a missing user to next()', async () => {
    const next = vi.fn();
    await handler({}, ({ user }) => user.name)(req(), mockRes() as unknown as Response, next);
    expect((next.mock.calls[0]![0] as AppError).status).toBe(401);
  });

  it('exposes its schemas for the OpenAPI generator', () => {
    expect(handler(schemas, () => null).schemas).toBe(schemas);
  });
});
