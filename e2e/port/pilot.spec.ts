import { expect, test } from '@playwright/test';

const tenant = '00000000-0000-0000-0000-000000000001';
const owner = '00000000-0000-0000-0000-000000000002';
const smoke = '00000000-0000-0000-0000-000000000003';
const benchmark = '00000000-0000-0000-0000-000000000004';
const benchmarkHost = 'workspace---candidate.example.azurecontainerapps.io';

function principal(object: string, role?: string) {
  const claims = [{ typ: 'tid', val: tenant }, { typ: 'oid', val: object }];
  if (role) claims.push({ typ: 'roles', val: role });
  return { 'x-ms-client-principal': Buffer.from(JSON.stringify({ auth_typ: 'aad', claims })).toString('base64') };
}

test('pilot gates static assets and API routes before processing requests', async ({ request }) => {
  const unauthenticated = await request.get('/');
  expect(unauthenticated.status()).toBe(401);
  expect((await unauthenticated.json()).code).toBe('sign_in_required');

  const ownerPage = await request.get('/', { headers: principal(owner) });
  expect(ownerPage.status()).toBe(200);
  const asset = (await ownerPage.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  expect(asset).toBeTruthy();
  expect((await request.get(asset!)).status()).toBe(401);

  const smokeHeaders = principal(smoke, 'Dashboard.Smoke.Read');
  expect((await request.get('/', { headers: smokeHeaders })).status()).toBe(403);
  expect((await request.post('/api/analytics/interactions', { headers: smokeHeaders, data: {} })).status()).toBe(403);
  // A malformed body is checked only after admission. It avoids a live Cosmos call.
  expect((await request.fetch('/api/dashboard', { method: 'QUERY', headers: smokeHeaders, data: {} })).status()).toBe(422);

  const benchmarkHeaders = principal(benchmark, 'Dashboard.Benchmark.Run');
  for (const path of ['/', asset!]) {
    expect((await request.get(path, { headers: benchmarkHeaders })).status()).toBe(403);
    expect((await request.get(path, { headers: { ...benchmarkHeaders, host: benchmarkHost } })).status()).toBe(200);
  }
  const benchmarkAdoption = await request.post('/api/analytics/interactions', {
    headers: { ...benchmarkHeaders, host: benchmarkHost }, data: {},
  });
  expect(benchmarkAdoption.status()).toBe(403);
  expect((await request.get('/api/analytics/report', { headers: principal(owner) })).status()).toBe(404);
});
