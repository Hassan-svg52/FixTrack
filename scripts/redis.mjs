/**
 * Starts the portable Redis in .tools/redis for `npm run app` (Windows).
 *
 * - Listens on 127.0.0.1:6379 only; its data lives in .data/redis.
 * - If something already answers on 6379 (another Redis, Memurai, Docker), uses that.
 * - If the portable Redis is not there, says so and stays idle: the API then
 *   falls back to its in-process stand-in, so the app still runs.
 * It never exits on its own, because `concurrently -k` would stop the app with it.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.join(root, '.tools', 'redis', 'redis-server.exe');
const dataDir = path.join(root, '.data', 'redis');
const PORT = 6379;

const idle = (message) => {
  console.log(message);
  setInterval(() => {}, 1 << 30);
};

const inUse = await new Promise((resolve) => {
  const socket = net.connect(PORT, '127.0.0.1');
  socket.once('connect', () => (socket.destroy(), resolve(true)));
  socket.once('error', () => resolve(false));
});

if (inUse) {
  idle(`Redis is already running on port ${PORT}; using it.`);
} else if (!existsSync(exe)) {
  idle(`Portable Redis not found at ${exe}; the API will use its in-process stand-in.`);
} else {
  mkdirSync(dataDir, { recursive: true });
  const redis = spawn(exe, ['--bind', '127.0.0.1', '--port', String(PORT), '--dir', dataDir, '--save', '60', '1', '--maxmemory', '256mb', '--maxmemory-policy', 'allkeys-lru'], {
    stdio: 'inherit',
  });
  const stop = () => redis.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('exit', stop);
  redis.on('exit', (code) => idle(`Redis stopped (code ${code}); the API will keep running without it.`));
}
