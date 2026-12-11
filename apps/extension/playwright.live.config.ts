import { defineConfig } from '@playwright/test';

/**
 * Runs against live websites and the production ranking API, so it is kept out of the default e2e run.
 * `pnpm bench:live` (optionally `-- --grep wikipedia` for one task).
 */
export default defineConfig({
  testDir: 'e2e/live',
  testMatch: '*.live.ts',
  outputDir: 'test-results/live-pw',
  timeout: 20 * 60_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off' },
});
