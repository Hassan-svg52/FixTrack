#!/usr/bin/env node
/**
 * Runs the Postman collection headless with Newman.
 *
 *   npm run test:api                         # boots an isolated API, runs, stops it
 *   npm run test:api -- --base-url http://localhost:5055   # use a server that is already running
 *
 * The isolated API is the normal server on an in-memory MongoDB replica set and
 * an in-process Redis mock, freshly seeded, on port 5099, so a run never
 * touches development data. Reports go to reports/postman/.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import newman from 'newman';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argBase = process.argv.indexOf('--base-url');
const externalBase = argBase > -1 ? process.argv[argBase + 1] : process.env.POSTMAN_BASE_URL;
const PORT = Number(process.env.POSTMAN_PORT ?? 5099);
const baseUrl = externalBase ?? `http://127.0.0.1:${PORT}`;
const reportDir = join(root, 'reports', 'postman');
mkdirSync(reportDir, { recursive: true });

let server;
function stopServer() {
  if (server && server.exitCode === null) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); // no process groups on Windows
      return;
    }
    try {
      process.kill(-server.pid, 'SIGTERM'); // whole process group: node (+ mongod)
    } catch {
      server.kill('SIGTERM');
    }
  }
}
process.on('SIGINT', () => (stopServer(), process.exit(130)));

async function waitForHealth(url, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (server && server.exitCode !== null) throw new Error(`API exited early with code ${server.exitCode}`);
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`API did not become healthy at ${url} within ${timeoutMs / 1000}s`);
}

if (!externalBase) {
  console.log(`Starting an isolated API on port ${PORT} (in-memory MongoDB + Redis mock)…`);
  server = spawn(process.execPath, ['--import', 'tsx', 'src/scripts/devMemory.ts'], {
    cwd: join(root, 'server'),
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      INIT_CWD: root, // where mongodb-memory-server looks for its cached binary
      NODE_ENV: 'development',
      PORT: String(PORT),
      REDIS_URL: 'memory://',
      RATE_LIMIT_AUTH_MAX: '1000',
      LOG_LEVEL: 'warn',
      APPOINTMENT_CONVERSION_INTERVAL_SECONDS: '3600',
    },
  });
}

try {
  await waitForHealth(baseUrl, 180_000);
  console.log(`API ready at ${baseUrl}. Running the collection…\n`);
  const summary = await new Promise((resolve, reject) =>
    newman.run(
      {
        collection: join(root, 'postman', 'FixTrack.postman_collection.json'),
        environment: join(root, 'postman', 'FixTrack.local.postman_environment.json'),
        envVar: [{ key: 'baseUrl', value: baseUrl }],
        reporters: ['cli', 'junit', 'json', 'htmlextra'],
        reporter: {
          junit: { export: join(reportDir, 'junit.xml') },
          json: { export: join(reportDir, 'summary.json') },
          htmlextra: { export: join(reportDir, 'report.html'), title: 'FixTrack API — Newman run', browserTitle: 'FixTrack API tests' },
        },
        timeoutRequest: 15_000,
      },
      (err, s) => (err ? reject(err) : resolve(s)),
    ),
  );
  const { requests, assertions } = summary.run.stats;
  const failed = summary.run.failures.length;
  console.log(`\nNewman: ${requests.total} requests, ${assertions.total} assertions, ${failed} failures. Reports: reports/postman/`);
  process.exitCode = failed ? 1 : 0;
} catch (err) {
  console.error(err.message ?? err);
  process.exitCode = 1;
} finally {
  stopServer();
}
