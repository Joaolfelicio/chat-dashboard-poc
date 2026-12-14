import { defineConfig, devices } from '@playwright/test';

const rustURL = 'http://127.0.0.1:18101';
const dotnetURL = 'http://127.0.0.1:18102';
const pilotURL = 'http://127.0.0.1:18103';
const referenceOnly = process.env.PORT_REFERENCE_ONLY === '1';

export default defineConfig({
  testDir: './',
  workers: 1,
  projects: [
    { name: 'rust-contract', testMatch: 'api.spec.ts', use: { baseURL: rustURL } },
    ...(referenceOnly ? [] : [
      { name: 'dotnet-contract', testMatch: ['api.spec.ts', 'maintenance-api.spec.ts', 'maintenance-details-api.spec.ts'], use: { baseURL: dotnetURL } },
      { name: 'dotnet-pilot-access', testMatch: 'pilot.spec.ts', use: { baseURL: pilotURL } },
      { name: 'dotnet-chromium', testMatch: ['**/port/dashboard.spec.ts', '**/port/maintenance-workspace.spec.ts', '**/port/maintenance-filters.spec.ts', '**/port/maintenance-details.spec.ts', '**/port/maintenance-chat.spec.ts', '**/adoption.spec.ts'], use: { ...devices['Desktop Chrome'], baseURL: dotnetURL } },
      { name: 'dotnet-webkit', testMatch: ['**/port/dashboard.spec.ts', '**/port/maintenance-workspace.spec.ts', '**/port/maintenance-filters.spec.ts', '**/port/maintenance-details.spec.ts', '**/port/maintenance-chat.spec.ts', '**/adoption.spec.ts'], use: { ...devices['iPhone 15'], baseURL: dotnetURL } },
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
    }, {
      command: 'dotnet run --project ../backend-dotnet --no-build --no-launch-profile -- --urls http://127.0.0.1:18103',
      // Use the port probe so readiness can keep its real Cosmos seed check.
      port: 18103,
      timeout: 120_000,
      env: {
        APP_MODE: 'pilot',
        PILOT_TENANT_ID: '00000000-0000-0000-0000-000000000001',
        PILOT_OWNER_OBJECT_ID: '00000000-0000-0000-0000-000000000002',
        PILOT_SMOKE_OBJECT_ID: '00000000-0000-0000-0000-000000000003',
        PILOT_BENCHMARK_OBJECT_ID: '00000000-0000-0000-0000-000000000004',
        PILOT_BENCHMARK_HOST: 'workspace---candidate.example.azurecontainerapps.io',
        PILOT_ID: 'test-pilot',
        COSMOS_ENDPOINT: 'https://unused.documents.azure.com/',
        COSMOS_DATABASE: 'dashboard',
        FOUNDRY_ENDPOINT: 'https://unused.services.ai.azure.com/',
        FOUNDRY_DEPLOYMENT: 'unused',
        AZURE_CLIENT_ID: '00000000-0000-0000-0000-000000000005',
        IDENTITY_ENDPOINT: 'http://127.0.0.1:1/unused',
        IDENTITY_HEADER: 'test-header',
      },
    }]),
  ],
});
