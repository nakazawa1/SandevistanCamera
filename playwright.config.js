import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser', fullyParallel: false, workers: 1, timeout: 60000,
  use: { baseURL: 'http://localhost:8086', browserName: 'chromium', channel: 'msedge', headless: true, viewport: { width: 1440, height: 1000 } },
  webServer: { command: 'node scripts/serve.mjs', env: { PORT: '8086' }, url: 'http://localhost:8086', reuseExistingServer: false, timeout: 15000 },
  reporter: [['list']],
});
