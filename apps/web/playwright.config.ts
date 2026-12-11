import { defineConfig } from '@playwright/test';

const PORT = 3108;

// Runs against a production build: pnpm -F web e2e (builds first).
export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/play`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
