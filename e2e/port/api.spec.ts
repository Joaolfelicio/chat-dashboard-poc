import { expect, request as api, test, type APIRequestContext } from '@playwright/test';
import type { DashboardQuery } from '../../frontend/src/api/contracts';

const root: DashboardQuery = { templateId: 'bike-share', filters: {}, sort: 'fixture', page: 1 };
const juneUnion = { dateFrom: '2026-06-01', dateTo: '2026-06-30', station: 'union' } as const;
const electric = { ...juneUnion, bikeType: 'e-bike' } as const;

async function dashboard(request: APIRequestContext, data: DashboardQuery, tableOnly = false) {
  const response = await request.fetch('/api/dashboard', {
    method: 'QUERY', data, headers: tableOnly ? { 'Dashboard-Projection': 'table' } : {},
  });
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('no-store');
  return response.json();
}

async function interpret(request: APIRequestContext, message: string, query: DashboardQuery) {
  const response = await request.post('/api/assistant/interpret', { data: {
    message, recentMessages: [], dashboard: { query, trendMode: 'line', selectedTripId: null },
  } });
  expect(response.status()).toBe(200);
  expect(response.headers()['server-timing']).toMatch(/^model;dur=\d+\.\d+$/);
  return response.json();
}

test('two-turn eval compares exact typed patches and the committed dashboard', async ({ request }) => {
  expect((await dashboard(request, root)).metrics.matchingTrips).toBe(996);
  const initial = await interpret(request, 'Show June trips from Union', root);
  expect(initial).toEqual({ outcome: 'actions', actions: [{ kind: 'set_filters', patch: juneUnion }] });
  const filtered = { ...root, filters: { ...root.filters, ...initial.actions[0].patch } };
  expect((await dashboard(request, filtered)).metrics.matchingTrips).toBe(60);

  for (const prompt of ['electric bike', 'e bike', 'ebikes only', 'Only electric bicycles, please.']) {
    const narrow = await interpret(request, prompt, filtered);
    expect(narrow, prompt).toEqual({
      outcome: 'actions', actions: [{ kind: 'set_filters', patch: { bikeType: 'e-bike' } }],
    });
    const committed = { ...filtered, filters: { ...filtered.filters, ...narrow.actions[0].patch } };
    expect(committed.filters).toEqual(electric);
    expect((await dashboard(request, committed)).metrics.matchingTrips).toBe(24);
  }

  expect(await interpret(request, 'Show rides from Makret on Monday.', filtered))
    .toEqual({ outcome: 'clarify', message: expect.any(String) });
  expect((await dashboard(request, filtered)).metrics.matchingTrips).toBe(60);
});

test('dashboard queries match the Rust reference for widgets, pages and empty state', async ({ request }, info) => {
  const scenarios: DashboardQuery[] = [
    root,
    { ...root, filters: juneUnion },
    { ...root, filters: electric },
    { ...root, filters: electric, sort: 'duration_desc', page: 2 },
    { ...root, filters: { dateFrom: '2027-01-01' } },
    { ...root, filters: { destinationStation: 'union', dayOfWeek: 'monday', text: 'market' } },
    { ...root, filters: { dayType: 'weekend', station: 'downtown', minDurationMinutes: 35 } },
    { ...root, filters: { text: ' #715 ' } },
    { ...root, filters: { dateFrom: '2026-06-03', dateTo: '2026-06-07', bikeType: 'classic' }, sort: 'duration_asc' },
    { ...root, page: 125 },
  ];
  const reference = info.project.name === 'dotnet-contract'
    ? await api.newContext({ baseURL: 'http://127.0.0.1:18101' })
    : undefined;
  try {
    for (const query of scenarios) {
      const actual = await dashboard(request, query);
      expect(await dashboard(request, query, true)).toEqual(actual.table.rows);
      expect(actual.table.rows.length).toBeLessThanOrEqual(8);
      if (reference) expect(actual).toEqual(await dashboard(reference, query));
    }
  } finally {
    await reference?.dispose();
  }
});

test('dashboard requires QUERY and rejects invalid filters and page bounds', async ({ request }) => {
  const wrongMethod = await request.post('/api/dashboard', { data: root });
  expect(wrongMethod.status()).toBe(405);
  expect(wrongMethod.headers().allow).toBe('QUERY');
  for (const query of [
    { ...root, page: 0 },
    { ...root, page: 126 },
    { ...root, filters: { dateFrom: '2026-07-01', dateTo: '2026-06-01' } },
    { ...root, filters: { bikeType: 'unknown' } },
  ]) {
    const response = await request.fetch('/api/dashboard', { method: 'QUERY', data: query });
    expect(response.status()).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'invalid_input' });
  }
  const malformed = await request.fetch('/api/dashboard', {
    method: 'QUERY', data: Buffer.from('{'), headers: { 'Content-Type': 'application/json' },
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toMatchObject({ code: 'invalid_json' });

  const invalidHistory = await request.post('/api/assistant/interpret', { data: {
    message: 'electric bike', recentMessages: [null], dashboard: null,
  } });
  expect(invalidHistory.status()).toBe(422);
  expect(await invalidHistory.json()).toMatchObject({ code: 'invalid_input' });
});
