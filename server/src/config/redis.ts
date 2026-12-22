import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * Redis is an accelerator, not a hard dependency: if it is not configured or
 * goes down, the API keeps serving (cache bypassed, rate limiting and token
 * denylist fall back to process memory) and logs the degradation clearly.
 */
let client: Redis | null = null;
let mode: 'disabled' | 'redis' | 'memory-mock' = 'disabled';

export async function connectRedis(url = env.REDIS_URL): Promise<void> {
  if (!url) {
    logger.warn('REDIS_URL not set: running without Redis (cache disabled, in-memory rate limiting).');
    return;
  }

  if (url.startsWith('memory://')) {
    // In-process Redis emulation used by the automated test-suite.
    const { default: RedisMock } = await import('ioredis-mock');
    client = new RedisMock({ keyPrefix: env.REDIS_KEY_PREFIX }) as unknown as Redis;
    mode = 'memory-mock';
    logger.info('Redis: using in-memory mock');
    return;
  }

  const redis = new Redis(url, {
    keyPrefix: env.REDIS_KEY_PREFIX,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 5_000,
    retryStrategy: (times) => Math.min(times * 1_000, 15_000),
  });

  let warned = false;
  redis.on('ready', () => {
    warned = false;
    logger.info('Redis connected');
  });
  redis.on('error', (err) => {
    if (!warned) logger.warn({ err: err.message }, 'Redis unavailable: degrading gracefully (will keep retrying)');
    warned = true;
  });

  client = redis;
  mode = 'redis';
  try {
    await redis.connect();
  } catch {
    // Non-fatal: the retry strategy keeps reconnecting in the background.
  }
}

/** Returns a usable client, or null when Redis is disabled / currently unreachable. */
export function getRedis(): Redis | null {
  if (!client) return null;
  if (mode === 'memory-mock') return client;
  return client.status === 'ready' ? client : null;
}

export function redisHealth() {
  if (!client) return { status: 'disabled' as const };
  if (mode === 'memory-mock') return { status: 'memory-mock' as const };
  return { status: client.status === 'ready' ? ('connected' as const) : ('unavailable' as const) };
}

export async function disconnectRedis() {
  if (client) {
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
  client = null;
  mode = 'disabled';
}
