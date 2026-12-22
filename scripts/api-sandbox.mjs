// Disposable seeded API on :5099 (same on Windows, macOS and Linux).
import { spawn } from 'node:child_process';

const env = { ...process.env, PORT: '5099', REDIS_URL: 'memory://', RATE_LIMIT_AUTH_MAX: '1000' };
spawn('npm run dev:memory -w server', { shell: true, stdio: 'inherit', env }).on('exit', (code) => process.exit(code ?? 0));
