import { defineConfig } from '@playwright/test';

const selfContained = process.env.E2E_SELF_CONTAINED === 'true';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  use: {
    baseURL:
      process.env.E2E_BASE_URL ||
      (selfContained ? 'http://127.0.0.1:5173' : 'http://127.0.0.1:8080'),
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: selfContained
    ? [
        {
          command: 'pnpm --filter @version-platform/api test:e2e:server',
          url: 'http://127.0.0.1:3000/api/v1/health',
          timeout: 120000,
          reuseExistingServer: false,
        },
        {
          command: 'pnpm --filter @version-platform/web dev -- --port 5173 --strictPort',
          url: 'http://127.0.0.1:5173',
          timeout: 30000,
          reuseExistingServer: false,
        },
      ]
    : undefined,
});
