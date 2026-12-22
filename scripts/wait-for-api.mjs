// Waits until the API is healthy, so the browser never opens on a half-started app.
// Uses node:http and ends by itself instead of fetch() + process.exit(): that pair can
// trip a libuv assertion (UV_HANDLE_CLOSING, exit code 0xC0000409) in Node 24.15 on Windows.
import http from 'node:http';

const url = `http://127.0.0.1:${process.env.PORT ?? 5000}/api/health`;
const until = Date.now() + 15 * 60_000; // the first run may download MongoDB

const healthy = () =>
  new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2_000, () => req.destroy());
  });

while (!(await healthy())) {
  if (Date.now() > until) {
    console.error(`The API did not start at ${url}`);
    process.exitCode = 1;
    break;
  }
  await new Promise((r) => setTimeout(r, 500));
}
