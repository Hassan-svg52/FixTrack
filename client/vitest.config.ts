import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Client unit and component tests (Vitest + React Testing Library on jsdom).
 *   npm test -w client | npm run test:coverage -w client
 */
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    restoreMocks: true,
    reporters: process.env.CI ? ['default', 'junit'] : ['default'],
    outputFile: { junit: 'reports/junit.xml' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/vite-env.d.ts', 'src/lib/types.ts'],
      reporter: ['text-summary', 'text', 'html', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      // Unit/component tests target the logic layers; whole pages are covered by the Playwright suite (e2e/).
      // Floors sit a little under the measured numbers so CI catches regressions, not noise.
      thresholds: {
        statements: 18,
        'src/lib/**': { statements: 75, branches: 70, functions: 70, lines: 75 },
        'src/hooks/**': { statements: 80, branches: 75, functions: 75, lines: 80 },
        'src/components/ui/**': { statements: 55, branches: 50, functions: 45, lines: 55 },
      },
    },
  },
});
