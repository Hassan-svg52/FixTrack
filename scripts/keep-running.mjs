/**
 * Runs one part of `npm run app` and starts it again if it crashes.
 *
 *   node scripts/keep-running.mjs <name> <command> [--first-run-args "<extra args>"]
 *
 * Some Node releases on Windows (24.15 among them) can crash outright when many
 * connections open at once (exit code 0xC0000409 / 3221226505). One crash should
 * not take the whole app down, so this restarts the command, at most 5 times in
 * 10 minutes. The extra args (e.g. --open for the browser) apply only to the
 * first start.
 */
import { spawn, spawnSync } from 'node:child_process';

const [name, command, flag, firstRunArgs = ''] = process.argv.slice(2);
if (!name || !command || (flag && flag !== '--first-run-args')) {
  console.error('usage: keep-running.mjs <name> <command> [--first-run-args "<args>"]');
  process.exit(2);
}

const MAX_RESTARTS = 5;
const WINDOW_MS = 10 * 60_000;
const restarts = [];
let child;
let stopping = false;

function start(first) {
  child = spawn(first && firstRunArgs ? `${command} ${firstRunArgs}` : command, { shell: true, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    if (code === 0) process.exit(0);
    const now = Date.now();
    while (restarts.length && now - restarts[0] > WINDOW_MS) restarts.shift();
    if (restarts.length >= MAX_RESTARTS) {
      console.error(`[${name}] crashed ${MAX_RESTARTS + 1} times in 10 minutes; giving up.`);
      process.exit(code ?? 1);
    }
    restarts.push(now);
    console.error(`[${name}] stopped unexpectedly (code ${code ?? signal}); starting it again in 2 s…`);
    setTimeout(() => start(false), 2_000);
  });
}

function stop() {
  stopping = true;
  if (child && child.exitCode === null) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

start(true);
