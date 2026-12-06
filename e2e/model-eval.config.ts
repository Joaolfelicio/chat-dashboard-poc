import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.EVAL_BROWSER_URL ?? 'http://127.0.0.1:18082';
const url = new URL(baseURL);
const hosted = process.env.EVAL_BROWSER_MODE === 'pilot';
const storageState = process.env.EVAL_BROWSER_STORAGE_STATE;
if (hosted) {
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.azurecontainerapps.io')
    || url.pathname !== '/' || url.port || url.username || url.password || url.search || url.hash
    || !storageState || !process.env.EVAL_PILOT_STAGE_RUN_ID || !process.env.EVAL_PILOT_REVISION) {
    throw new Error('Set the staged Azure URL, private owner storage state, stage run ID and revision');
  }
} else if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)) {
  throw new Error('Use a loopback-only eval server');
}

export default defineConfig({
  testDir: '.',
  testMatch: 'model-eval.benchmark.ts',
  workers: 1,
  retries: 0,
  timeout: 720_000,
  use: { ...devices['Desktop Chrome'], baseURL, storageState: hosted ? storageState : undefined },
});
