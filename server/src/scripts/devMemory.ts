/**
 * Zero-infrastructure dev mode: `npm run dev:memory`.
 *
 * Starts a single-node in-memory MongoDB *replica set* (so multi-document
 * transactions are real), uses REDIS_URL from .env (or the in-process mock when
 * it is empty), seeds the demo
 * workshop and then boots the normal server entrypoint. Data is lost on exit.
 * For anything persistent use `npm run app` (below), Docker (`npm run services:up`) or Atlas.
 *
 * With `--persist` (`npm run app`) the database files and JWT secret live in
 * .data/, so data and sessions survive restarts; the demo workshop is seeded
 * only the first time. Delete .data/ to start over.
 */
// Load server/.env first so its REDIS_URL, JWT_SECRET, PORT and TZ are honoured;
// MONGODB_URI is overridden below with the in-memory replica set.
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

if (process.env.NODE_ENV === 'production') {
  console.error('dev:memory is a development tool and refuses to run with NODE_ENV=production.');
  process.exit(1);
}

const persist = process.argv.includes('--persist');
const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.data');
const dbPath = path.join(dataDir, 'db');
// The replica set stores its own host:port on disk, so a persistent one needs a fixed port.
const PERSIST_PORT = 27027;

function isPortFree(port: number) {
  return new Promise<boolean>((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

if (persist) {
  if (!(await isPortFree(PERSIST_PORT))) {
    console.error(`Port ${PERSIST_PORT} is in use: FixTrack is probably already running in another window. Close it and try again.`);
    process.exit(1);
  }
  mkdirSync(dbPath, { recursive: true });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    const secretFile = path.join(dataDir, 'jwt-secret');
    if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(48).toString('hex'), { mode: 0o600 });
    process.env.JWT_SECRET = readFileSync(secretFile, 'utf8').trim();
  }
}

const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
  ...(persist ? { instanceOpts: [{ dbPath, port: PERSIST_PORT, storageEngine: 'wiredTiger' as const }] } : {}),
});
process.env.MONGODB_URI = replSet.getUri('fixtrack');
process.env.REDIS_URL ||= 'memory://';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  console.warn('[dev:memory] JWT_SECRET not set — using a random one (sessions end when the process restarts).');
}

// Imported only after the environment above is in place (env.ts validates on import).
const { connectDB, disconnectDB } = await import('../config/db.js');
const { seedDatabase } = await import('./seedData.js');
await connectDB();
const { Shop } = await import('../models/Shop.js');
if (persist && (await Shop.exists({}))) {
  console.warn(`[app] Using the existing database in ${dataDir}`);
} else {
  const summary = await seedDatabase({ reset: true });
  console.warn('[dev:memory] Seeded demo workshop:', JSON.stringify(summary.created));
}
await disconnectDB();

// mongodb-memory-server reaps its mongod child when this process exits; the
// server's own SIGINT/SIGTERM handler performs the graceful shutdown.
await import('../index.js');
