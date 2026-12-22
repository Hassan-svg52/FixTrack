import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApi } from '../../src/docs/openapi.js';
import { runTransaction } from '../../src/utils/transaction.js';
import { auth, login, startStack, stopStack, type TestContext } from '../helpers.js';

/**
 * Contract tests driven by the generated OpenAPI document: every documented
 * route really exists, rejects anonymous callers, and refuses roles it does not
 * list. Adding a route automatically adds it to these checks.
 */
let ctx: TestContext;
const tokens: Record<'customer' | 'mechanic' | 'admin', string> = { customer: '', mechanic: '', admin: '' };

type Op = { 'x-roles': string[]; security: unknown[] };
const spec = buildOpenApi() as { paths: Record<string, Record<string, Op>> };
const ops = Object.entries(spec.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ path, method, op })));
const concrete = (p: string) => p.replace('{plate}', 'NOPE-0000').replace(/\{\w+\}/g, new Types.ObjectId().toString());
const send = (method: string, url: string) => (ctx.api as unknown as Record<string, (u: string) => ReturnType<TestContext['api']['get']>>)[method]!(url);

beforeAll(async () => {
  ctx = await startStack();
  tokens.admin = await login(ctx, 'admin@fixtrack.dev');
  tokens.mechanic = await login(ctx, 'imran@fixtrack.dev');
  tokens.customer = await login(ctx, 'customer@fixtrack.dev');
});
afterAll(() => stopStack(ctx));

describe('test isolation', () => {
  it('runs against a throwaway in-memory replica set, never the developer database', () => {
    const c = mongoose.connection;
    expect(c.name).toBe('fixtrack_test');
    expect(c.port).not.toBe(27017);
    expect(ctx.replSet.getUri()).toContain('127.0.0.1');
  });
});

describe('OpenAPI contract', () => {
  const secured = ops.filter((o) => o.op.security.length > 0);

  it.each(secured.map((o) => [o.method.toUpperCase(), o.path]))('%s %s rejects anonymous callers with 401', async (method, path) => {
    const res = await send(method.toLowerCase(), concrete(path));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  const restricted = secured.flatMap((o) =>
    (['customer', 'mechanic', 'admin'] as const).filter((r) => !o.op['x-roles'].includes(r)).map((role) => [o.method.toUpperCase(), o.path, role] as const),
  );

  it.each(restricted)('%s %s refuses role %s with 403', async (method, path, role) => {
    const res = await send(method.toLowerCase(), concrete(path)).set(auth(tokens[role]));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('serves the spec and Swagger UI', async () => {
    const json = await ctx.api.get('/api/openapi.json');
    expect(json.status).toBe(200);
    expect(Object.keys(json.body.paths).length).toBe(Object.keys(spec.paths).length);
    const ui = await ctx.api.get('/api/docs/');
    expect(ui.status).toBe(200);
    expect(ui.text).toContain('swagger-ui');
  });
});

describe('error handling and edge cases', () => {
  it('rejects malformed JSON with 400', async () => {
    const res = await ctx.api.post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'BAD_REQUEST', message: 'Malformed JSON in request body.' });
  });

  it('rejects bodies over 1 MB with 400', async () => {
    const res = await ctx.api.post('/api/auth/login').send({ email: 'a@b.co', password: 'x'.repeat(1_100_000) });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Request body is too large.');
  });

  it('validates path ids before touching the database', async () => {
    const res = await ctx.api.get('/api/jobs/not-an-id').set(auth(tokens.admin));
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ id: 'Invalid id' });
  });

  it('returns 404 for a well-formed id that does not exist', async () => {
    const res = await ctx.api.get(`/api/jobs/${new Types.ObjectId()}`).set(auth(tokens.admin));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('caps page size', async () => {
    const res = await ctx.api.get('/api/jobs?limit=500').set(auth(tokens.admin));
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toHaveProperty('limit');
  });

  it('rejects a tampered token', async () => {
    const [h, p] = tokens.admin.split('.');
    const res = await ctx.api.get('/api/auth/me').set(auth(`${h}.${p}.invalidsignature`));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });

  it('echoes a caller-supplied request id in the header and error body', async () => {
    const res = await ctx.api.get('/api/nope').set('X-Request-Id', 'trace-abc-123');
    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBe('trace-abc-123');
    expect(res.body.error).toMatchObject({ code: 'ROUTE_NOT_FOUND', requestId: 'trace-abc-123' });
  });

  it('only grants CORS to the configured client origin', async () => {
    const ok = await ctx.api.get('/api/public/shop').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await ctx.api.get('/api/public/shop').set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('ignores Mongo operators smuggled into login', async () => {
    const res = await ctx.api.post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(422);
  });
});

describe('MongoDB transactions (NFR-4.3)', () => {
  const Probe = mongoose.models.TxProbe ?? mongoose.model('TxProbe', new mongoose.Schema({ label: String }));

  it('commits every write together', async () => {
    await runTransaction(async (session) => {
      await Probe.create([{ label: 'commit-a' }], { session });
      await Probe.create([{ label: 'commit-b' }], { session });
    });
    expect(await Probe.countDocuments({ label: /^commit-/ })).toBe(2);
  });

  it('rolls back every write when any step fails', async () => {
    await expect(
      runTransaction(async (session) => {
        await Probe.create([{ label: 'rollback-a' }], { session });
        throw new Error('simulated failure after the first write');
      }),
    ).rejects.toThrow('simulated failure');
    expect(await Probe.countDocuments({ label: /^rollback-/ })).toBe(0);
  });
});
