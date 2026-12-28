import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5188', viewport: { width: 1440, height: 860 }, browserName: (process.env.BROWSER_NAME as 'chromium' | 'firefox') ?? 'chromium' },
  webServer: { command: 'npx vite --port 5188 --strictPort --bypass-lock', url: 'http://localhost:5188', reuseExistingServer: !process.env.CI },
});
