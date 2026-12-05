import { expect, test } from '@playwright/test';

test('browser sends literal QUERY with JSON to Axum', async ({ page }) => {
  await page.goto('/');
  const request = page.waitForRequest('/api/dashboard');
  const payload = { templateId: 'bike-share', filters: {}, sort: 'fixture', page: 1 };
  const result = await page.evaluate(async (query) => {
    const response = await fetch('/api/dashboard', {
      method: 'QUERY',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
    });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }, payload);
  const observed = await request;
  expect(observed.method()).toBe('QUERY');
  expect(observed.postDataJSON()).toEqual(payload);
  expect(result.status).toBe(200);
  expect(result.cache).toBe('no-store');
  if ('metrics' in result.body) {
    expect(result.body.metrics.matchingTrips).toBe(996);
    expect(result.body.table.rows).toHaveLength(8);
  } else {
    expect(result.body).toEqual(payload);
  }
  const wrongMethod = await page.request.post('/api/dashboard', { data: payload });
  expect(wrongMethod.status()).toBe(405);
  expect(wrongMethod.headers().allow).toBe('QUERY');
});
