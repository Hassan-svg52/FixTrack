import { defineConfig } from 'vitest/config';

/**
 * Two projects:
 *  - unit:        pure logic, middleware and helpers. No database, no network; runs in seconds.
 *  - integration: Supertest against the real Express app on an in-memory MongoDB
 *                 replica set (real transactions) and an in-process Redis mock.
 *                 It never touches the developer's own database or Redis.
 *
 *   npm run test:unit | npm run test:integration | npm test (both) | npm run test:coverage
 */
export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['tests/env.ts'],
    reporters: process.env.CI ? ['default', 'junit'] : ['default'],
    outputFile: { junit: 'reports/junit.xml' },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], testTimeout: 10_000 },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 180_000,
          // Each file boots its own replica set; running them one at a time keeps memory and ports predictable.
          fileParallelism: false,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/scripts/**', 'src/index.ts', 'src/types.d.ts'],
      reporter: ['text-summary', 'text', 'html', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      // Floors set a little under the measured numbers so CI fails on a real regression, not on noise.
      thresholds: { statements: 80, branches: 65, functions: 80, lines: 80 },
    },
  },
});
