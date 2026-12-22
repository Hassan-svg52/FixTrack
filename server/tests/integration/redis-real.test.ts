/**
 * The same Redis features the rest of the suite checks against ioredis-mock, run against a REAL Redis server:
 * cache-aside with namespace versioning, rate limiting, and the logout token denylist.
 *
 * Runs only when REDIS_TEST_URL is set (CI starts a redis:7 service; locally use the portable Redis):
 *   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npm run test:integration -w server -- redis-real
 * Use a spare DB index such as /15: the test empties that DB, and only that DB.
 */
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { getRedis, redisHealth } from '../../src/config/redis.js';
import { errorHandler } from '../../src/middleware/error.js';
import { rateLimit } from '../../src/middleware/rateLimit.js';
import { auth, login, startStack, stopStack, type TestContext } from '../helpers.js';

const url = process.env.REDIS_TEST_URL;
const P = env.REDIS_KEY_PREFIX;

describe.skipIf(!url)('real Redis server', () => {
  let ctx: TestContext;
  let admin: string;
  const redis = () => getRedis()!;
  // ioredis adds the key prefix to commands but not to KEYS patterns or results.
  const keys = async (pattern: string) => (await redis().keys(`${P}${pattern}`)).map((k) => k.slice(P.length)).sort();

  beforeAll(async () => {
    ctx = await startStack({ redisUrl: url });
    admin = await login(ctx, 'admin@fixtrack.dev');
  });
  afterAll(async () => {
    await getRedis()?.flushdb();
    await stopStack(ctx);
  });

  it('the API reports a live Redis connection, not the mock', async () => {
    expect(redisHealth().status).toBe('connected');
    const res = await ctx.api.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.redis).toEqual({ status: 'connected' });
    expect(await redis().ping()).toBe('PONG');
  });

  it('caches the job-status snapshot in Redis with a TTL and serves the second request from it', async () => {
    const first = await ctx.api.get('/api/analytics/status').set(auth(admin));
    expect(first.status).toBe(200);
    const cachedKeys = await keys('c:analytics:*:status-snapshot');
    expect(cachedKeys).toHaveLength(1);
    const ttl = await redis().ttl(cachedKeys[0]!);
    expect(ttl).toBeGreaterThan(0);

    // Overwrite the stored value: if the API answers with it, the response really came from Redis.
    const key = cachedKeys[0]!;
    const stored = JSON.parse((await redis().get(key))!) as Record<string, unknown>;
    await redis().set(key, JSON.stringify({ ...stored, servedFromRedis: true }), 'EX', ttl);
    const second = await ctx.api.get('/api/analytics/status').set(auth(admin));
    expect(second.body).toMatchObject({ servedFromRedis: true });
  });

  it('a write bumps the namespace version, so the next read misses the old entry and goes to MongoDB', async () => {
    const before = await ctx.api.get('/api/service-categories').set(auth(admin));
    expect(before.status).toBe(200);
    const [ns] = await keys('nsv:categories:*').then((k) => (k.length ? k : [null]));
    const versionBefore = ns ? Number(await redis().get(ns)) : 0;

    const created = await ctx.api.post('/api/service-categories').set(auth(admin)).send({ name: `Redis check ${Date.now()}`, basePrice: 1500 });
    expect(created.status).toBe(201);
    const [nsAfter] = await keys('nsv:categories:*');
    expect(Number(await redis().get(nsAfter!))).toBe(versionBefore + 1);

    const after = await ctx.api.get('/api/service-categories').set(auth(admin));
    const names = (body: unknown) => JSON.stringify(body);
    expect(names(after.body)).toContain('Redis check');
    expect(names(before.body)).not.toContain('Redis check');
  });

  it('counts rate-limit hits in Redis, expires the window, and answers 429 past the limit', async () => {
    const name = `real-${Date.now()}`;
    const app = express();
    app.set('trust proxy', true);
    app.get('/x', rateLimit({ name, max: 3, windowSeconds: 30 }), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await request(app).get('/x').set('X-Forwarded-For', '203.0.113.7')).status);
    expect(statuses).toEqual([200, 200, 200, 429]);

    const [counter] = await keys(`rl:${name}:*`);
    expect(counter).toBe(`rl:${name}:203.0.113.7`);
    expect(await redis().get(counter!)).toBe('4');
    const pttl = await redis().pttl(counter!);
    expect(pttl).toBeGreaterThan(0);
    expect(pttl).toBeLessThanOrEqual(30_000);
  });

  it('logout stores the token in the Redis denylist until it expires, and the token stops working', async () => {
    const token = await login(ctx, 'customer@fixtrack.dev');
    expect((await ctx.api.get('/api/auth/me').set(auth(token))).status).toBe(200);
    expect((await ctx.api.post('/api/auth/logout').set(auth(token))).status).toBeLessThan(300);

    const deny = await keys('deny:*');
    expect(deny.length).toBeGreaterThan(0);
    const ttl = await redis().ttl(deny[deny.length - 1]!);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(3600); // JWT_EXPIRES_IN=1h in the test env

    const after = await ctx.api.get('/api/auth/me').set(auth(token));
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('TOKEN_REVOKED');
  });
});
