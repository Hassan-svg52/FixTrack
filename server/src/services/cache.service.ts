import { getRedis } from '../config/redis.js';
import { logger } from '../config/logger.js';

/**
 * Cache-aside helper with namespace versioning.
 *
 * Every cached key lives under a namespace (e.g. `analytics:<shopId>`). Writes
 * invalidate a whole namespace in O(1) by incrementing its version counter, so
 * stale entries are never read again and simply expire via their TTL — no
 * KEYS/SCAN sweeps needed.
 */
export const CacheNS = {
  analytics: (shopId: string) => `analytics:${shopId}`,
  inventory: (shopId: string) => `inventory:${shopId}`,
  categories: (shopId: string) => `categories:${shopId}`,
  shop: (shopId: string) => `shop:${shopId}`,
  vehicle: (vehicleId: string) => `vehicle:${vehicleId}`,
  plates: (shopId: string) => `plates:${shopId}`,
  workload: (shopId: string) => `workload:${shopId}`,
} as const;

async function nsVersion(ns: string): Promise<string> {
  const redis = getRedis();
  if (!redis) return '0';
  return (await redis.get(`nsv:${ns}`)) ?? '0';
}

export async function cached<T>(ns: string, key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const redis = getRedis();
  if (!redis) return loader();

  let fullKey: string | null = null;
  try {
    fullKey = `c:${ns}:v${await nsVersion(ns)}:${key}`;
    const hit = await redis.get(fullKey);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch (err) {
    logger.debug({ err, ns, key }, 'cache read failed, falling back to source');
  }

  const value = await loader();
  if (fullKey) {
    try {
      await redis.set(fullKey, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      logger.debug({ err, ns, key }, 'cache write failed');
    }
  }
  return value;
}

export async function invalidate(...namespaces: string[]): Promise<void> {
  const redis = getRedis();
  if (!redis || namespaces.length === 0) return;
  try {
    const pipeline = redis.pipeline();
    for (const ns of new Set(namespaces)) pipeline.incr(`nsv:${ns}`);
    await pipeline.exec();
  } catch (err) {
    logger.warn({ err, namespaces }, 'cache invalidation failed');
  }
}

/** Stable cache key from a params object (sorted keys, undefined dropped). */
export function keyOf(params: Record<string, unknown>): string {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join('&') || 'all';
}
