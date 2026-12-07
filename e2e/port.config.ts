import { defineConfig, devices } from '@playwright/test';

const rustURL = 'http://127.0.0.1:18101';
const dotnetURL = 'http://127.0.0.1:18102';
const referenceOnly = process.env.PORT_REFERENCE_ONLY === '1';

export default defineConfig({
  testDir: './',
  workers: 1,
  projects: [
    { name: 'rust-contract', testMatch: 'api.spec.ts', use: { baseURL: rustURL } },
    ...(referenceOnly ? [] : [
      { name: 'dotnet-contract', testMatch: 'api.spec.ts', use: { baseURL: dotnetURL } },
      { name: 'dotnet-chromium', testMatch: ['**/port/dashboard.spec.ts', '**/adoption.spec.ts'], use: { ...devices['Desktop Chrome'], baseURL: dotnetURL } },
      { name: 'dotnet-webkit', testMatch: ['**/port/dashboard.spec.ts', '**/adoption.spec.ts'], use: { ...devices['iPhone 15'], baseURL: dotnetURL } },
    ]),
  ],
  webServer: [
    {
      command: 'APP_ADDR=127.0.0.1:18101 ASSISTANT_PROVIDER=stub cargo run --locked --manifest-path ../backend/Cargo.toml',
      url: `${rustURL}/healthz`,
      timeout: 120_000,
    },
    ...(referenceOnly ? [] : [{
      command: 'dotnet run --project ../backend-dotnet --no-launch-profile -- --urls http://127.0.0.1:18102',
      url: `${dotnetURL}/healthz`,
      timeout: 120_000,
    }]),
  ],
});
