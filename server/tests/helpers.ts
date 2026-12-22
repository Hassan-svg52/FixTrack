import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { connectRedis, disconnectRedis, getRedis } from '../src/config/redis.js';
import { createApp } from '../src/app.js';
import { initSockets } from '../src/sockets/index.js';
import { seedDatabase } from '../src/scripts/seedData.js';

export const PASSWORD = 'FixTrack@2026';

/**
 * Supertest opens a new TCP connection per request by default. Hundreds in quick
 * succession crash Node itself on some Windows machines (exit code 0xC0000409),
 * so the suites reuse connections through a keep-alive agent instead.
 */
const keepAlive = new http.Agent({ keepAlive: true });
function pooledRequest(server: http.Server): ReturnType<typeof request> {
  const api = request(server);
  return new Proxy(api, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => (value.apply(target, args) as request.Test).agent(keepAlive);
    },
  });
}

export interface TestContext {
  replSet: MongoMemoryReplSet;
  server: http.Server;
  baseUrl: string;
  api: ReturnType<typeof request>;
}

/** Boots a full stack: in-memory replica set (real transactions), Redis mock, HTTP + Socket.io. */
/** `redisUrl` defaults to the in-process mock; pass a real server (its own DB index) to test against Redis itself. */
export async function startStack({ redisUrl = 'memory://' }: { redisUrl?: string } = {}): Promise<TestContext> {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await connectDB(replSet.getUri('fixtrack_test'));
  await connectRedis(redisUrl);
  if (redisUrl !== 'memory://' && !getRedis()) throw new Error(`Redis at ${redisUrl} is not reachable`);
  await getRedis()?.flushdb(); // only the selected DB, never a whole real server
  await seedDatabase({ reset: true });

  const app = createApp();
  const server = http.createServer(app);
  initSockets(server);
  await new Promise<void>((r) => server.listen(0, r));
  const { port } = server.address() as AddressInfo;
  return { replSet, server, baseUrl: `http://127.0.0.1:${port}`, api: pooledRequest(server) };
}

export async function stopStack(ctx: TestContext | undefined) {
  if (!ctx) return;
  keepAlive.destroy();
  await new Promise<void>((r) => ctx.server.close(() => r()));
  await disconnectRedis();
  await disconnectDB();
  await ctx.replSet.stop();
}

export async function login(ctx: TestContext, email: string, password = PASSWORD): Promise<string> {
  const res = await ctx.api.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token as string;
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export { mongoose };
