import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.EVAL_BROWSER_URL ?? 'http://127.0.0.1:18082';
const url = new URL(baseURL);
const hosted = process.env.EVAL_BROWSER_MODE === 'pilot';
if (hosted) {
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.azurecontainerapps.io') || !url.hostname.includes('---')
    || url.pathname !== '/' || url.port || url.username || url.password || url.search || url.hash
    || !process.env.EVAL_BROWSER_BEARER_TOKEN || !process.env.EVAL_PILOT_STAGE_RUN_ID
    || !process.env.EVAL_PILOT_STAGE_ATTEMPT || !process.env.EVAL_PILOT_REVISION) {
    throw new Error('Set the labelled Azure URL, federated benchmark token and staged release metadata');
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
  use: { ...devices['Desktop Chrome'], baseURL },
});
