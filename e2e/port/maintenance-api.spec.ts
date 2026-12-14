import { expect, test } from '@playwright/test';

const fleet = { templateId: 'fleet-maintenance', shopId: 'shop-north', filters: {}, page: 1 };

test('Fleet uses literal QUERY and scopes counts before paging', async ({ request }) => {
  const wrongMethod = await request.post('/api/dashboard', { data: fleet });
  expect(wrongMethod.status()).toBe(405);

  const reply = await request.fetch('/api/dashboard', { method: 'QUERY', data: fleet });
  expect(reply.status()).toBe(200);
  const result = await reply.json();
  expect(result.total).toBe(111);
  expect(result.rows).toHaveLength(10);
  expect(result.rows[0]).toMatchObject({ id: 'job-40', status: 'blocked', overdue: true });
  expect(result.priorities.map((row: { id: string }) => row.id)).toEqual(['job-42', 'job-43']);
});

test('Fleet rejects an unauthorized shop and invalid payloads', async ({ request }) => {
  const unauthorized = await request.fetch('/api/dashboard', {
    method: 'QUERY', data: { ...fleet, shopId: 'shop-south' },
  });
  expect(unauthorized.status()).toBe(404);
  expect(await unauthorized.text()).not.toContain('Morgan');

  const invalid = await request.fetch('/api/dashboard', {
    method: 'QUERY', data: { ...fleet, viewerId: 'person-morgan' },
  });
  expect(invalid.status()).toBe(422);
});
