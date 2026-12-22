/**
 * Runs the real-Redis integration test (server/tests/integration/redis-real.test.ts).
 *
 * Uses REDIS_TEST_URL if set, otherwise DB 15 of the local Redis that `npm run app` starts on 127.0.0.1:6379.
 * The test empties only that DB, so the app's own cache in DB 0 is left alone.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const env = { ...process.env, REDIS_TEST_URL: process.env.REDIS_TEST_URL || 'redis://127.0.0.1:6379/15' };
console.log(`Real Redis test against ${env.REDIS_TEST_URL}`);
spawn(process.execPath, [join(here, 'vitest.mjs'), 'run', '--project', 'integration', 'tests/integration/redis-real.test.ts', '--reporter=verbose'], {
  cwd: join(here, '..', 'server'),
  env,
  stdio: 'inherit',
}).on('exit', (code) => process.exit(code ?? 1));
