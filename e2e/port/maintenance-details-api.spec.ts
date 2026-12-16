import { expect, test } from '@playwright/test';

test('job details explain the overdue blocker and project approved labels', async ({ request }) => {
  const reply = await request.get('/api/maintenance/shops/shop-north/jobs/job-40');
  expect(reply.status()).toBe(200);
  expect(reply.headers()['cache-control']).toBe('no-store');
  const result = await reply.json();
  expect(result).toMatchObject({
    id: 'job-40', status: 'blocked', overdue: true, dueDate: '2026-06-17',
    blocker: 'Brake assembly', assignee: 'Morgan Taylor',
    summary: 'Waiting on Brake assembly. The job is overdue.',
    checklist: [{ title: 'Run brake test', waitingFor: ['Brake assembly'] }],
    partsOrders: [{ title: 'Brake assembly', assignee: 'Morgan Taylor' }],
  });
  expect(JSON.stringify(result)).not.toContain('person-morgan');
});

test('missing and inaccessible jobs give the same direct-read response', async ({ request }) => {
  const missing = await request.get('/api/maintenance/shops/shop-north/jobs/job-99999');
  const inaccessible = await request.get('/api/maintenance/shops/shop-south/jobs/job-300');
  const wrongShop = await request.get('/api/maintenance/shops/shop-north/jobs/job-300');
  expect(missing.status()).toBe(404);
  expect(inaccessible.status()).toBe(404);
  expect(wrongShop.status()).toBe(404);
  expect(await inaccessible.json()).toEqual(await missing.json());
  expect(await wrongShop.json()).toEqual(await missing.json());
});
