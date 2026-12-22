# FixTrack: Redis Caching, Rate Limiting and Session Revocation

**Project:** FixTrack, smart garage management and real-time vehicle service tracking
**Part of:** CLO-04 Q1, Web Application and API Testing
**Stack:** Node.js 24, Express 5, MongoDB, Redis (ioredis), Vitest + Supertest

## 1. What Redis does in FixTrack

Redis is an accelerator, not a hard dependency. FixTrack uses it for three things:

| Feature | Why | Redis key | Expiry |
|---|---|---|---|
| **Cache** (cache-aside) | Dashboard, analytics, inventory, categories and workload are expensive MongoDB aggregations | `c:<namespace>:v<version>:<key>` | 30–300 s |
| **Cache invalidation** | A write must never leave stale data on screen | `nsv:<namespace>` (version counter) | none |
| **Rate limiting** | Slow down password guessing and API abuse; shared across server instances | `rl:<name>:<ip>` | the window (e.g. 15 min) |
| **Logout (token denylist)** | A JWT stays valid until it expires; logout must end it now | `deny:<token id>` | the token's remaining lifetime |

All keys are prefixed with `fixtrack:` so several apps can share one Redis server.

**If Redis is down,** the API keeps serving. The cache is bypassed, and rate limits and the denylist fall back to process memory. The health check reports the state (`connected`, `unavailable`, `disabled`).

```
Browser ──► Express API ──► cached(ns, key, ttl, loader)
                               │ hit  → return value from Redis
                               │ miss → run loader (MongoDB) → store in Redis with TTL
            write (POST/PATCH) ──► invalidate(ns) → INCR nsv:<ns>  (old keys are never read again)
```

## 2. Code

### 2.1 Connection: `server/src/config/redis.ts`

```ts
const redis = new Redis(url, {
  keyPrefix: env.REDIS_KEY_PREFIX,      // "fixtrack:"
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,            // fail fast instead of queueing when Redis is down
  connectTimeout: 5_000,
  retryStrategy: (times) => Math.min(times * 1_000, 15_000),
});

/** Returns a usable client, or null when Redis is disabled / currently unreachable. */
export function getRedis(): Redis | null {
  if (!client) return null;
  if (mode === 'memory-mock') return client;          // ioredis-mock, used by the test suite
  return client.status === 'ready' ? client : null;
}
```

### 2.2 Cache-aside with namespace versioning: `server/src/services/cache.service.ts`

```ts
export async function cached<T>(ns: string, key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const redis = getRedis();
  if (!redis) return loader();                                   // no Redis: go straight to MongoDB

  const fullKey = `c:${ns}:v${await nsVersion(ns)}:${key}`;
  const hit = await redis.get(fullKey);
  if (hit !== null) return JSON.parse(hit) as T;                 // cache hit

  const value = await loader();                                  // cache miss: MongoDB
  await redis.set(fullKey, JSON.stringify(value), 'EX', ttlSeconds);
  return value;
}

/** O(1) invalidation of a whole namespace: bump its version, old keys expire on their own. */
export async function invalidate(...namespaces: string[]): Promise<void> {
  const pipeline = getRedis()!.pipeline();
  for (const ns of new Set(namespaces)) pipeline.incr(`nsv:${ns}`);
  await pipeline.exec();
}
```

(Error handling is trimmed here; a failed Redis read or write falls back to the loader.)

Example use, the live job-status snapshot (`analytics.service.ts`):

```ts
return cached(CacheNS.analytics(String(shopId)), 'status-snapshot', 30, async () => {
  /* MongoDB aggregation */
});
```

And every write that changes those numbers calls, for example, `invalidate(CacheNS.categories(shopId), CacheNS.analytics(shopId))`.

### 2.3 Rate limiting: `server/src/middleware/rateLimit.ts`

```ts
async function hit(key: string, windowSeconds: number) {
  const redis = getRedis();
  if (redis) {
    const res = await redis.multi().incr(key).pttl(key).exec();  // atomic count + time left
    const count = Number(res?.[0]?.[1] ?? 1);
    let ttl = Number(res?.[1]?.[1] ?? -1);
    if (ttl < 0) {                                               // first hit in this window
      await redis.pexpire(key, windowSeconds * 1000);
      ttl = windowSeconds * 1000;
    }
    return { count, resetMs: ttl };
  }
  /* in-memory fallback */
}
```

The middleware sets `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`, and past the limit answers **429** with `Retry-After`.

### 2.4 Logout: `server/src/services/token.service.ts`

```ts
export async function revokeToken(jti: string, exp: number) {
  const ttl = Math.max(1, exp - Math.floor(Date.now() / 1000));  // only as long as the token could live
  await getRedis()?.set(`deny:${jti}`, '1', 'EX', ttl);
}

async function isRevoked(jti: string) {
  return (await getRedis()?.exists(`deny:${jti}`)) === 1;       // checked on every authenticated request
}
```

### 2.5 Running Redis locally: `scripts/redis.mjs`

`start.bat` / `npm run app` starts a portable Redis next to the API:

```js
spawn(exe, ['--bind', '127.0.0.1', '--port', '6379', '--dir', dataDir,
            '--save', '60', '1', '--maxmemory', '256mb', '--maxmemory-policy', 'allkeys-lru']);
```

It listens on `127.0.0.1` only, saves to `.data/redis`, and evicts least-recently-used keys at 256 MB. Configuration is one line in `server/.env`: `REDIS_URL=redis://127.0.0.1:6379`.

## 3. Tests

| Level | File | Redis | Tests |
|---|---|---|---|
| Unit | `server/tests/unit/cache-ratelimit-token.test.ts` | ioredis-mock + no Redis | 12: cache hit/miss, TTL, invalidation, key building, running without Redis, rate limit headers and 429, token revocation with TTL |
| Integration | `server/tests/integration/auth-vehicles-appointments.test.ts`, `operations-analytics.test.ts` | ioredis-mock | Logout revokes the token; rate limit with `Retry-After`; vehicle lookup cached; revenue cache cleared after a payment; workload cache refreshed on reassignment |
| **Real Redis** | `server/tests/integration/redis-real.test.ts` | **real Redis server** | 5, below |

### 3.1 Real Redis test cases

| ID | Test | Steps | Expected | Result |
|---|---|---|---|---|
| RD-01 | Live connection | `GET /api/health`, `PING` | `redis: connected`, `PONG` | Pass |
| RD-02 | Cache hit | Request `/api/analytics/status`; change the stored value in Redis; request again | Key exists with a TTL; 2nd response is the changed value, so it came from Redis | Pass |
| RD-03 | Invalidation | Create a service category | `nsv:categories:*` goes up by 1; next list includes the new category | Pass |
| RD-04 | Rate limit | 4 requests, limit 3 | 200, 200, 200, **429**; counter = 4 with an expiry ≤ 30 s | Pass |
| RD-05 | Logout | Log in, log out, reuse the token | `deny:<id>` key with TTL ≤ token life; old token → **401 `TOKEN_REVOKED`** | Pass |

The core of RD-02, which proves the answer really comes from Redis:

```ts
const first = await ctx.api.get('/api/analytics/status').set(auth(admin));
const [key] = await keys('c:analytics:*:status-snapshot');
expect(await redis().ttl(key)).toBeGreaterThan(0);

const stored = JSON.parse((await redis().get(key))!);
await redis().set(key, JSON.stringify({ ...stored, servedFromRedis: true }), 'EX', 30);
const second = await ctx.api.get('/api/analytics/status').set(auth(admin));
expect(second.body).toMatchObject({ servedFromRedis: true });
```

### 3.2 How to run

```bash
start.bat                 # or: npm run app   (starts Redis, API and web)
npm run test:redis        # real Redis tests on DB 15; DB 0 (the app's cache) is not touched
```

In CI, the `server-tests` job starts a `redis:7-alpine` service and runs the same test (`.github/workflows/ci.yml`).

## 4. Results

| Check | Result |
|---|---|
| `npm run test:redis` | **5 / 5 passed** (local Redis 5.0.14.1 and Redis 7 in GitHub Actions) |
| Unit and integration tests (Redis mock) | All passing (part of the 395 server tests) |
| Health check on the running app | `{"mongo":{"status":"connected"},"redis":{"status":"connected"}}` |
| Same request twice, `GET /api/analytics/dashboard` | **0.312 s** (MongoDB) → **0.011 s** (Redis), about 28× faster |
| App's cache keys untouched by the test | 11 keys before, 11 after |

Keys written by the running app (`redis-cli keys "*"`, shop id shortened):

```
fixtrack:c:analytics:<shop>:v0:status-snapshot
fixtrack:c:analytics:<shop>:v0:revenue:from=…&granularity=day&to=…
fixtrack:c:inventory:<shop>:v0:low-stock
fixtrack:c:categories:<shop>:v0:active
fixtrack:c:workload:<shop>:v0:active
fixtrack:rl:login:::1:admin@fixtrack.dev
fixtrack:rl:api:::1
```

**Evidence:** [`evidence/redis-real-run.log`](evidence/redis-real-run.log), [`evidence/redis-live.txt`](evidence/redis-live.txt), [`evidence/terminal-redis.png`](evidence/terminal-redis.png), and the "Real Redis tests" step in the GitHub Actions run.

## 5. Files

| File | Role |
|---|---|
| `server/src/config/redis.ts` | Connection, health, graceful fallback |
| `server/src/services/cache.service.ts` | `cached()`, `invalidate()`, namespaces |
| `server/src/middleware/rateLimit.ts` | Redis-backed rate limiter |
| `server/src/services/token.service.ts` | Logout denylist |
| `server/src/config/env.ts` | `REDIS_URL`, `REDIS_KEY_PREFIX` |
| `scripts/redis.mjs`, `start.bat` | Start the portable Redis with the app |
| `scripts/test-redis.mjs` | `npm run test:redis` |
| `server/tests/unit/cache-ratelimit-token.test.ts` | Unit tests (mock) |
| `server/tests/integration/redis-real.test.ts` | Real Redis tests |
| `.github/workflows/ci.yml` | Redis 7 service in CI |
