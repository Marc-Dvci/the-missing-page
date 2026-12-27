import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['json', { outputFile: 'test-results/e2e.json' }]] : 'list',
  use: { baseURL: 'http://127.0.0.1:8091', launchOptions: { args: ['--mute-audio'] } },
  // No keys: the page has to work as static files, and the live parts answer from recordings.
  webServer: {
    command: 'npm run build && node src/server/node.ts',
    env: { PORT: '8091', MODEL_API_KEY: '', MEKO_API_KEY: '' },
    url: 'http://127.0.0.1:8091/api/health',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
