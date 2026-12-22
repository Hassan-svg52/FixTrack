/**
 * Starts Vitest from the real path of the current workspace.
 *
 * Some Windows terminals (VS Code's included) report the folder with a lower-case
 * drive letter. Vitest then loads itself twice, as c: and C:, and every test file
 * fails with "failed to find the current suite".
 */
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const cwd = realpathSync.native(process.cwd());
const vitestDir = dirname(createRequire(join(cwd, 'package.json')).resolve('vitest/package.json'));
const cli = realpathSync.native(join(vitestDir, 'vitest.mjs'));

spawn(process.execPath, [cli, ...process.argv.slice(2)], { cwd, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 1));
