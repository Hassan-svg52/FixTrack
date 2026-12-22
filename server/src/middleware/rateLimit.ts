import type { NextFunction, Request, Response } from 'express';
import { getRedis } from '../config/redis.js';
import { AppError } from '../utils/AppError.js';

interface Options {
  name: string;
  max: number;
  windowSeconds: number;
  /** Defaults to client IP. */
  key?: (req: Request) => string;
  message?: string;
}

const memory = new Map<string, { count: number; resetAt: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
}, 60_000).unref();

async function hit(key: string, windowSeconds: number): Promise<{ count: number; resetMs: number }> {
  const redis = getRedis();
  if (redis) {
    try {
      const res = await redis.multi().incr(key).pttl(key).exec();
      const count = Number(res?.[0]?.[1] ?? 1);
      let ttl = Number(res?.[1]?.[1] ?? -1);
      if (ttl < 0) {
        await redis.pexpire(key, windowSeconds * 1000);
        ttl = windowSeconds * 1000;
      }
      return { count, resetMs: ttl };
    } catch {
      /* fall back to memory */
    }
  }
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { count: 1, resetMs: windowSeconds * 1000 };
  }
  entry.count += 1;
  return { count: entry.count, resetMs: entry.resetAt - now };
}

/** Fixed-window limiter backed by Redis (shared across instances) with in-memory fallback. */
export function rateLimit(opts: Options) {
  const limiter = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = opts.key ? opts.key(req) : (req.ip ?? 'unknown');
      const { count, resetMs } = await hit(`rl:${opts.name}:${id}`, opts.windowSeconds);
      const remaining = Math.max(0, opts.max - count);
      res.setHeader('RateLimit-Limit', String(opts.max));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(Math.ceil(resetMs / 1000)));
      if (count > opts.max) {
        res.setHeader('Retry-After', String(Math.ceil(resetMs / 1000)));
        const minutes = Math.max(1, Math.ceil(resetMs / 60_000));
        return next(AppError.tooMany(opts.message ?? `Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`));
      }
      next();
    } catch (err) {
      next(err);
    }
  };
  return Object.assign(limiter, { rateLimit: { name: opts.name, max: opts.max, windowSeconds: opts.windowSeconds } });
}
