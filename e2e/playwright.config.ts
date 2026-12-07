import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:18080';

export default defineConfig({
  testDir: '.',
  workers: process.env.CI ? 1 : undefined,
  testMatch: '**/*.spec.ts',
  testIgnore: '**/port/**',
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: devices['iPhone 15'] },
  ],
  webServer: {
    command: 'npm --prefix ../frontend run build && APP_ADDR=127.0.0.1:18080 ASSISTANT_PROVIDER=stub cargo run --locked --manifest-path ../backend/Cargo.toml',
    url: baseURL,
    timeout: 180_000,
  },
});
