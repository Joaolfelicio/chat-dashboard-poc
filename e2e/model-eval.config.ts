import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.EVAL_BROWSER_URL ?? 'http://127.0.0.1:18082';
const url = new URL(baseURL);
if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)) {
  throw new Error('Use a loopback-only eval server');
}

export default defineConfig({
  testDir: '.',
  testMatch: 'model-eval.benchmark.ts',
  workers: 1,
  retries: 0,
  timeout: 720_000,
  use: { ...devices['Desktop Chrome'], baseURL },
});
