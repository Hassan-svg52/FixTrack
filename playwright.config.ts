import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests (Playwright).
 *
 *   npm run test:e2e            headless, Chromium
 *   npm run test:e2e:ui         Playwright's interactive UI mode
 *   npm run test:e2e:report     open the last HTML report
 *
 * Playwright starts its own stack so runs are deterministic and never touch
 * development data or ports:
 *   - API on :5077: the real server on a fresh in-memory MongoDB replica set,
 *     seeded with the demo workshop, with an in-process Redis mock.
 *   - Web on :5178: the Vite dev server, proxying /api and /socket.io to :5077.
 * Tests create their own customers, vehicles and jobs through the API, so they
 * can run in any order.
 */
const API_PORT = 5077;
const WEB_PORT = 5178;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  outputDir: 'reports/e2e/artifacts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : 3,
  reporter: [['list'], ['html', { outputFolder: 'reports/e2e/html', open: 'never' }], ['junit', { outputFile: 'reports/e2e/junit.xml' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    timezoneId: 'Asia/Karachi',
    locale: 'en-US',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 780 } }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    {
      command: 'npm run dev:memory -w server',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        REDIS_URL: 'memory://',
        CLIENT_URL: `http://localhost:${WEB_PORT}`,
        RATE_LIMIT_AUTH_MAX: '1000',
        RATE_LIMIT_API_MAX: '100000',
        APPOINTMENT_CONVERSION_INTERVAL_SECONDS: '3600',
        TZ: 'Asia/Karachi',
      },
    },
    {
      // --bypass-lock: Vite 8 refuses a second dev server for the same project; this one is isolated (own port + API).
      command: `npm run dev -w client -- --port ${WEB_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      env: { VITE_DEV_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`, VITE_API_URL: '', VITE_CACHE_DIR: 'node_modules/.vite-e2e' },
    },
  ],
});
