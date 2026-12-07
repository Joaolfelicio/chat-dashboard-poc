import { expect, request as api, test, type APIRequestContext } from '@playwright/test';
import type { DashboardQuery, InterpretRequest } from '../../frontend/src/api/contracts';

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

async function interpret(
  request: APIRequestContext, message: string, query: DashboardQuery,
  history: Partial<NonNullable<InterpretRequest['dashboard']>> = {},
) {
  const response = await request.post('/api/assistant/interpret', { data: {
    message, recentMessages: [], dashboard: { query, trendMode: 'line', selectedTripId: null, ...history },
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

test('trip details return the existing wire fields and not-found error', async ({ request }) => {
  const detail = await request.get('/api/trips/984');
  expect(detail.status()).toBe(200);
  expect(await detail.json()).toEqual({
    trip: {
      id: 984, serviceDate: '2026-06-28', originStation: 'Market', destinationStation: 'Union',
      bikeType: 'classic', durationMinutes: 70,
    },
    destinationStation: 'Union', departureTime: '2026-06-28T17:58:00-05:00',
    arrivalTime: '2026-06-28T19:08:00-05:00', distanceKm: 12.8,
  });
  for (const id of ['99999', '0', 'not-a-trip']) {
    const missing = await request.get(`/api/trips/${id}`);
    expect(missing.status()).toBe(404);
    expect(await missing.json()).toEqual({ code: 'trip_not_found', message: 'That trip could not be found.' });
  }
});

test('trip interpretation resolves one record without proposing a dashboard change', async ({ request }) => {
  const current: DashboardQuery = { ...root, filters: juneUnion, sort: 'duration_asc', page: 3 };
  const opened = (tripId: number) => ({ outcome: 'actions', actions: [{ kind: 'open_trip', tripId }] });

  for (const [prompt, id] of [
    ['Open trip #984', 984],
    ['Open trip #99999', 99999],
    ['Open the trip from Market to Union that took 19 minutes.', 729],
    ['Can you open the Market to Union ride that took 19 minutes?', 729],
    ['Open the trip from Market to Union that took 1 hour and 10 minutes.', 984],
    ['Open the trip with longest duration', 612],
  ] as const) {
    expect(await interpret(request, prompt, current), prompt).toEqual(opened(id));
  }

  for (const [prompt, query, feedback] of [
    ['Open the trip from Market to Union that took 7 minutes.', root, 'Multiple trips match'],
    ['Open the trip from Market to Union that took 18 minutes.', root, 'No trips matched'],
    ['Open the trip from Market to Union that took 19 minutes.', { ...current, filters: electric }, 'No trips matched'],
    ['Open the longest trip.', root, 'Multiple trips match'],
    ['Reopen that trip.', root, 'Which trip should I reopen?'],
  ] as const) {
    expect(await interpret(request, prompt, query), prompt)
      .toEqual({ outcome: 'clarify', message: expect.stringContaining(feedback) });
  }
  expect(await interpret(request, 'Reopen that trip.', current, { selectedTripId: 612, lastOpenedTripId: 729 }))
    .toEqual(opened(729));
  expect((await dashboard(request, current)).table.page).toBe(3);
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
