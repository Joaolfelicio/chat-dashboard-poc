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

test('assignee lookup finds later-page people without exposing the other shop', async ({ request }) => {
  const options = await request.fetch('/api/dashboard/assignees', {
    method: 'QUERY', data: { templateId: fleet.templateId, shopId: fleet.shopId, scope: 'any', text: 'Morgan' },
  });
  expect(options.ok()).toBeTruthy();
  expect((await options.json()).people.map((person: { personId: string }) => person.personId))
    .toEqual(['person-casey', 'person-morgan', 'person-morgan-parts']);
  const results = await request.fetch('/api/dashboard', {
    method: 'QUERY', data: { ...fleet, filters: { assignee: { scope: 'any', personIds: ['person-morgan'] } } },
  });
  expect(results.ok()).toBeTruthy();
  const view = await results.json();
  expect(view.total).toBe(100);
  expect(view.rows.map((row: { id: string }) => row.id)).toEqual(Array.from({ length: 10 }, (_, index) => `job-${100 + index}`));
});

test('name groups use full authorized results and canonical IDs', async ({ request }) => {
  for (const [mode, expected] of [['startsWith', 102], ['contains', 103]]) {
    const reply = await request.fetch('/api/dashboard', {
      method: 'QUERY', data: { ...fleet, filters: { assignee: { scope: 'any', nameGroup: { mode, text: 'Morgan' } } } },
    });
    expect(reply.ok()).toBeTruthy();
    const view = await reply.json();
    expect(view.total).toBe(expected);
    expect(view.filters.assignee.personIds).not.toContain('person-other-morgan');
    expect(JSON.stringify(view.filters)).not.toContain('nameGroup');
  }
  const denied = await request.fetch('/api/dashboard', {
    method: 'QUERY', data: { ...fleet, filters: { assignee: { scope: 'any', personIds: ['person-other-morgan'] } } },
  });
  expect(denied.status()).toBe(422);
});

test('deadline filtering includes blocked overdue work and sorts before paging', async ({ request }) => {
  const reply = await request.fetch('/api/dashboard', {
    method: 'QUERY', data: {
      ...fleet, filters: { deadlineState: { operator: 'equals', value: 'overdue' } },
      sort: { field: 'dueDate', direction: 'descending' },
    },
  });
  expect(reply.ok()).toBeTruthy();
  const view = await reply.json();
  expect(view.total).toBe(2);
  expect(view.rows.map((row: { id: string }) => row.id)).toEqual(['job-40', 'job-41']);
  expect(view.counts).toMatchObject({ blocked: 1, overdue: 1 });
});

test('empty scoped matches are distinguished from denied or malformed requests', async ({ request }) => {
  const query = { templateId: fleet.templateId, shopId: fleet.shopId, scope: 'partsOrder', text: 'unknown' };
  const search = (data: object) => request.fetch('/api/dashboard/assignees', { method: 'QUERY', data });
  const empty = await search(query);
  expect(empty.status()).toBe(200);
  expect(await empty.json()).toEqual({ people: [], total: 0, continuation: null });
  expect((await search({ ...query, offset: 1 })).status()).toBe(422);
  expect((await search({ ...query, shopId: 'shop-south' })).status()).toBe(404);
  expect((await search({ ...query, scope: 'person' })).status()).toBe(422);
  expect((await request.post('/api/dashboard/assignees', { data: query })).status()).toBe(405);
});

test('Fleet adoption accepts operations and rejects values, unknown fields, and conflicting replays', async ({ request }) => {
  const body = {
    templateId: 'fleet-maintenance',
    interactionId: crypto.randomUUID(), sessionId: crypto.randomUUID(),
    occurredAt: '2026-06-18T16:00:00Z', source: 'chat', actionKinds: ['set_filters', 'set_sort'],
    operations: [{ kind: 'set_filters', field: 'assignee', mode: 'equals' }, { kind: 'set_sort', field: 'dueDate', mode: 'ascending' }],
  };
  const post = (data: object) => request.post('/api/analytics/interactions', { data });
  expect((await post(body)).status()).toBe(204);
  expect((await post(body)).status()).toBe(204);
  expect((await post({ ...body, operations: [{ ...body.operations[0], value: 'private marker' }, body.operations[1]] })).status()).toBe(422);
  expect((await post({ ...body, operations: [{ ...body.operations[0], field: 'private marker' }, body.operations[1]] })).status()).toBe(422);
  expect((await post({ ...body, operations: [body.operations[0], { ...body.operations[1], mode: 'descending' }] })).status()).toBe(409);
});
