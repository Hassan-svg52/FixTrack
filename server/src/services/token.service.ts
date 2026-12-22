import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import { User } from '../models/User.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import type { Role } from '../utils/constants.js';

interface TokenPayload {
  sub: string;
  role: Role;
  shopId: string;
  tv: number;
  jti: string;
  exp: number;
}

const ISSUER = 'fixtrack-api';
const AUDIENCE = 'fixtrack-app';

/** NFR-5.6 — stateless JWT; only revocations are stored (with TTL = remaining lifetime). */
export function signAccessToken(user: { id: string; role: Role; shopId: Types.ObjectId | string; tokenVersion?: number }) {
  const jti = crypto.randomUUID();
  const token = jwt.sign({ role: user.role, shopId: String(user.shopId), tv: user.tokenVersion ?? 0 }, env.JWT_SECRET, {
    subject: user.id,
    jwtid: jti,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
  const decoded = jwt.decode(token) as { exp: number };
  return { token, expiresAt: new Date(decoded.exp * 1000).toISOString() };
}

// ---------- Denylist (FR-1.6) ----------
const memoryDenylist = new Map<string, number>();

export async function revokeToken(jti: string, exp: number) {
  const ttl = Math.max(1, exp - Math.floor(Date.now() / 1000));
  const redis = getRedis();
  if (redis) {
    try {
      await redis.set(`deny:${jti}`, '1', 'EX', ttl);
      return;
    } catch {
      /* fall through to memory */
    }
  }
  memoryDenylist.set(jti, exp * 1000);
}

async function isRevoked(jti: string): Promise<boolean> {
  const memExp = memoryDenylist.get(jti);
  if (memExp) {
    if (memExp > Date.now()) return true;
    memoryDenylist.delete(jti);
  }
  const redis = getRedis();
  if (!redis) return false;
  try {
    return (await redis.exists(`deny:${jti}`)) === 1;
  } catch {
    return false;
  }
}

/** Verifies a token and loads the live user; shared by HTTP and Socket.io auth. */
export async function resolveUserFromToken(token: string): Promise<AuthUser> {
  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { issuer: ISSUER, audience: AUDIENCE }) as TokenPayload;
  } catch (err) {
    const expired = err instanceof jwt.TokenExpiredError;
    throw new AppError(401, expired ? 'Your session has expired. Please sign in again.' : 'Invalid session. Please sign in again.', expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID');
  }

  if (!Types.ObjectId.isValid(payload.sub) || (await isRevoked(payload.jti))) {
    throw new AppError(401, 'Your session has ended. Please sign in again.', 'TOKEN_REVOKED');
  }

  const user = await User.findById(payload.sub).select('+tokenVersion name email phone role shopId isActive').lean();
  if (!user || !user.isActive) throw new AppError(401, 'This account is no longer active.', 'ACCOUNT_INACTIVE');
  if ((user.tokenVersion ?? 0) !== payload.tv) {
    throw new AppError(401, 'Your session has ended. Please sign in again.', 'TOKEN_REVOKED');
  }

  return {
    id: String(user._id),
    _id: user._id,
    shopId: user.shopId,
    role: user.role as Role,
    name: user.name,
    email: user.email,
    phone: user.phone,
    jti: payload.jti,
    exp: payload.exp,
  };
}

// Periodically prune the in-memory fallback.
setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of memoryDenylist) if (exp <= now) memoryDenylist.delete(k);
}, 60_000).unref();
