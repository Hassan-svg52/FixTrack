import express from 'express';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../src/config/env.js';
import { connectRedis, disconnectRedis, getRedis, redisHealth } from '../../src/config/redis.js';
import { errorHandler } from '../../src/middleware/error.js';
import { rateLimit } from '../../src/middleware/rateLimit.js';
import { CacheNS, cached, invalidate, keyOf } from '../../src/services/cache.service.js';
import { resolveUserFromToken, revokeToken, signAccessToken } from '../../src/services/token.service.js';

describe('cache-aside with namespace versioning (Redis)', () => {
  beforeEach(async () => {
    await connectRedis('memory://');
    await getRedis()!.flushall();
  });
  afterEach(() => disconnectRedis());

  it('calls the loader once, then serves from cache', async () => {
    const loader = vi.fn(async () => ({ total: 42 }));
    expect(await cached('ns:a', 'k', 60, loader)).toEqual({ total: 42 });
    expect(await cached('ns:a', 'k', 60, loader)).toEqual({ total: 42 });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('sets a TTL on cached entries', async () => {
    await cached('ns:ttl', 'k', 120, async () => 1);
    const keys = await getRedis()!.keys('*c:ns:ttl*');
    expect(keys).toHaveLength(1);
    const ttl = await getRedis()!.ttl(keys[0]!.replace(env.REDIS_KEY_PREFIX, ''));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(120);
  });

  it('invalidating a namespace makes every key in it miss, without touching other namespaces', async () => {
    let n = 0;
    const loader = async () => ++n;
    await cached('ns:x', 'a', 60, loader);
    await cached('ns:x', 'b', 60, loader);
    await cached('ns:y', 'a', 60, loader);
    expect(n).toBe(3);
    await invalidate('ns:x');
    expect(await cached('ns:x', 'a', 60, loader)).toBe(4);
    expect(await cached('ns:x', 'b', 60, loader)).toBe(5);
    expect(await cached('ns:y', 'a', 60, loader)).toBe(3); // still cached
  });

  it('builds stable keys regardless of parameter order and drops empty values', () => {
    expect(keyOf({ b: 2, a: 1, c: undefined, d: '' })).toBe('a=1&b=2');
    expect(keyOf({ a: 1, b: 2 })).toBe(keyOf({ b: 2, a: 1 }));
    expect(keyOf({})).toBe('all');
  });

  it('names namespaces per shop or vehicle', () => {
    expect(CacheNS.analytics('s1')).toBe('analytics:s1');
    expect(CacheNS.vehicle('v1')).toBe('vehicle:v1');
  });
});

describe('graceful degradation without Redis', () => {
  beforeEach(() => disconnectRedis());

  it('reports Redis as disabled and bypasses the cache', async () => {
    expect(redisHealth().status).toBe('disabled');
    const loader = vi.fn(async () => 'fresh');
    await cached('ns', 'k', 60, loader);
    await cached('ns', 'k', 60, loader);
    expect(loader).toHaveBeenCalledTimes(2);
    await expect(invalidate('ns')).resolves.toBeUndefined();
  });

  it('still rate-limits from process memory and sets standard headers', async () => {
    const app = express();
    app.get('/x', rateLimit({ name: `unit-${Date.now()}`, max: 2, windowSeconds: 60 }), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    const a = await request(app).get('/x');
    const b = await request(app).get('/x');
    const c = await request(app).get('/x');
    expect([a.status, b.status, c.status]).toEqual([200, 200, 429]);
    expect(a.headers['ratelimit-limit']).toBe('2');
    expect(b.headers['ratelimit-remaining']).toBe('0');
    expect(c.headers['retry-after']).toBeDefined();
    expect(c.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('JWT access tokens (NFR-2.2, FR-1.6)', () => {
  afterAll(() => disconnectRedis());
  const user = { id: new Types.ObjectId().toString(), role: 'mechanic' as const, shopId: new Types.ObjectId(), tokenVersion: 3 };

  it('signs role, shop and token version with issuer, audience, subject and a unique id', () => {
    const a = signAccessToken(user);
    const b = signAccessToken(user);
    const claims = jwt.verify(a.token, env.JWT_SECRET) as jwt.JwtPayload;
    expect(claims).toMatchObject({ sub: user.id, role: 'mechanic', shopId: String(user.shopId), tv: 3, iss: 'fixtrack-api', aud: 'fixtrack-app' });
    expect(claims.jti).not.toBe((jwt.decode(b.token) as jwt.JwtPayload).jti);
    expect(new Date(a.expiresAt).getTime()).toBe(claims.exp! * 1000);
  });

  it('rejects tokens signed with another secret, or for another audience', async () => {
    const forged = jwt.sign({ role: 'admin', shopId: 'x', tv: 0 }, 'some-other-secret-that-is-long-enough!!', { subject: user.id, issuer: 'fixtrack-api', audience: 'fixtrack-app', jwtid: 'j' });
    await expect(resolveUserFromToken(forged)).rejects.toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
    const wrongAud = jwt.sign({ role: 'admin', shopId: 'x', tv: 0 }, env.JWT_SECRET, { subject: user.id, issuer: 'fixtrack-api', audience: 'someone-else', jwtid: 'j' });
    await expect(resolveUserFromToken(wrongAud)).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
    await expect(resolveUserFromToken('not.a.jwt')).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
  });

  it('tells the user when the session has expired', async () => {
    const expired = jwt.sign({ role: 'admin', shopId: 'x', tv: 0, exp: Math.floor(Date.now() / 1000) - 10 }, env.JWT_SECRET, { subject: user.id, issuer: 'fixtrack-api', audience: 'fixtrack-app', jwtid: 'j' });
    await expect(resolveUserFromToken(expired)).rejects.toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
  });

  it('refuses a revoked token before loading the user (in-memory denylist when Redis is down)', async () => {
    await disconnectRedis();
    const { token } = signAccessToken(user);
    const { jti, exp } = jwt.decode(token) as { jti: string; exp: number };
    await revokeToken(jti, exp);
    await expect(resolveUserFromToken(token)).rejects.toMatchObject({ status: 401, code: 'TOKEN_REVOKED' });
  });

  it('stores revocations in Redis with a TTL equal to the remaining lifetime', async () => {
    await connectRedis('memory://');
    const { token } = signAccessToken(user);
    const { jti, exp } = jwt.decode(token) as { jti: string; exp: number };
    await revokeToken(jti, exp);
    const ttl = await getRedis()!.ttl(`deny:${jti}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(exp - Math.floor(Date.now() / 1000));
    await expect(resolveUserFromToken(token)).rejects.toMatchObject({ code: 'TOKEN_REVOKED' });
  });
});
