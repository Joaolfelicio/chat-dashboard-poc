import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

const contract = parse(readFileSync(new URL('../specs/001-chat-dashboard/contracts/openapi.yaml', import.meta.url), 'utf8'));
const contractId = 'https://dashboard.invalid/openapi';
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema(contract, contractId);

function matchesSchema(name: string, body: unknown) {
  const validate = ajv.compile({ $ref: `${contractId}#/components/schemas/${name}` });
  expect(validate(body), ajv.errorsText(validate.errors)).toBe(true);
}

test('browser request and live results match the OpenAPI 3.2 contract', async ({ page }) => {
  expect(contract.openapi).toMatch(/^3\.2\./);
  const route = contract.paths['/api/dashboard'];
  expect(route.post).toBeUndefined();
  expect(route.query.requestBody.content['application/json'].schema.$ref).toBe('#/components/schemas/DashboardQuery');
  expect(route.query.responses['200'].content['application/json'].schema.oneOf).toContainEqual({
    $ref: '#/components/schemas/DashboardRows',
  });

  await page.goto('/');
  const request = page.waitForRequest('/api/dashboard');
  const result = page.waitForResponse('/api/dashboard');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  expect((await request).method()).toBe('QUERY');
  matchesSchema('DashboardQuery', (await request).postDataJSON());
  expect((await result).status()).toBe(200);
  matchesSchema('DashboardResult', await (await result).json());

  const lastPage = await page.request.fetch('/api/dashboard', {
    method: 'QUERY',
    headers: { 'Dashboard-Projection': 'table' },
    data: { ...(await request).postDataJSON(), page: 125 },
  });
  expect(lastPage.ok()).toBeTruthy();
  const lastRows = await lastPage.json();
  matchesSchema('DashboardRows', lastRows);
  expect(lastRows.map((row: {id: number}) => row.id)).toEqual([993, 994, 995, 996]);

  const clarification = await page.request.post('/api/assistant/interpret', { data: {
    message: 'Show me the busiest ones', recentMessages: [],
    dashboard: { query: (await request).postDataJSON(), trendMode: 'line', selectedTripId: null },
  } });
  expect(clarification.status()).toBe(200);
  expect(clarification.headers()['assistant-source']).toBe('rust_parser');
  matchesSchema('Interpretation', await clarification.json());
  const detail = await page.request.get('/api/trips/984');
  expect(detail.status()).toBe(200);
  matchesSchema('TripDetail', await detail.json());
  const missing = await page.request.get('/api/trips/999999');
  expect(missing.status()).toBe(404);
  matchesSchema('Error', await missing.json());

  const event = {
    interactionId: crypto.randomUUID(), sessionId: crypto.randomUUID(), occurredAt: new Date().toISOString(),
    templateId: 'bike-share', source: 'chat', actionKinds: ['set_filters'], fromSuggestion: true,
  };
  matchesSchema('AdoptionEvent', event);
  const recorded = await page.request.post('/api/analytics/interactions', { data: event });
  const replay = await page.request.post('/api/analytics/interactions', { data: event });
  expect(recorded.status()).toBe(204);
  expect(replay.status()).toBe(204);
});
