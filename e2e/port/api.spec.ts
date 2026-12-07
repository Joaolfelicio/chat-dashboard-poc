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

test('read-only answers use the expected filter scope and comparison groups', async ({ request }) => {
  const june: DashboardQuery = { ...root, page: 2, filters: { dateFrom: '2026-06-01', dateTo: '2026-06-30' } };
  const aprilUnion: DashboardQuery = {
    ...root, filters: { dateFrom: '2026-04-01', dateTo: '2026-04-30', station: 'union' },
  };
  const before = await dashboard(request, aprilUnion);
  for (const [prompt, query, scope, result] of [
    ['How many rides are in this view?', june, 'Using the dashboard’s current filters', '388 trips matched.'],
    ['For these dates, how many rides ended at Union on weekends?', june, 'Using a separate query', '21 trips matched.'],
    ['Did more rides start at Market or Union on Saturdays? By how many?', june, 'Using a separate query',
      'Market had 9 trips. Union had 12 trips. Union had 3 more.'],
    ['Were there more trips on weekdays or weekends?', june, 'Using the dashboard’s current filters',
      'Weekdays had 256 trips. Weekends had 132 trips. Weekdays had 124 more.'],
    ['How many trips went from Market to Union in June?', aprilUnion, 'Using a separate query',
      '14 trips matched.'],
    ['How many trips across all trips?', aprilUnion, 'Across all trips in the dataset', '996 trips matched.'],
  ] as const) {
    const answer = await interpret(request, prompt, query);
    expect(answer, prompt).toEqual({ outcome: 'answer', message: expect.stringContaining(result) });
    expect(answer.message).toContain(scope);
    if (scope.startsWith('Using')) expect(answer.message).toContain('2026-06-01 through 2026-06-30');
  }
  expect(await dashboard(request, aprilUnion)).toEqual(before);
  expect(await interpret(request, 'How many trips from Market in this view?', aprilUnion))
    .toEqual({ outcome: 'clarify', message: expect.stringContaining('conflict with this view') });
  expect(await interpret(request, 'Which station had the most delays?', june))
    .toEqual({ outcome: 'unsupported', message: expect.any(String) });
  expect(await interpret(request, 'Sort by duration descending, then count the rides in this view.', june))
    .toEqual({ outcome: 'clarify', message: expect.any(String) });
});

test('ranked answers carry ordered IDs and bound references to the latest ranked results', async ({ request }) => {
  const marketMondays: DashboardQuery = { ...root, page: 3, filters: { station: 'market', dayOfWeek: 'monday' } };
  const ranked = await interpret(request, 'What are the three longest trips in this view?', marketMondays);
  expect(ranked).toEqual({
    outcome: 'answer', rankedTripIds: [70, 69, 522], message: expect.stringContaining('Trip #69 · 51 min'),
  });
  expect(await interpret(request, 'Open the second one.', marketMondays, { rankedTripIds: ranked.rankedTripIds }))
    .toEqual({ outcome: 'actions', actions: [{ kind: 'open_trip', tripId: 69 }] });
  expect(await interpret(request, 'Open the eighth one.', marketMondays, { rankedTripIds: ranked.rankedTripIds }))
    .toEqual({ outcome: 'clarify', message: expect.any(String) });
  expect(await interpret(request, 'Open that trip.', marketMondays))
    .toEqual({ outcome: 'clarify', message: expect.any(String) });
  const single = await interpret(request, 'What was the longest e-bike ride in this view?',
    { ...root, filters: { dateFrom: '2026-06-01', dateTo: '2026-06-30' } });
  expect(single).toEqual({ outcome: 'answer', message: expect.stringContaining('Trip #621'), rankedTripIds: [621] });
  expect(await interpret(request, 'Open that trip.', root, { rankedTripIds: [621] }))
    .toEqual({ outcome: 'actions', actions: [{ kind: 'open_trip', tripId: 621 }] });
  expect(await interpret(request, 'What are the top 20 longest trips?', root))
    .toEqual({ outcome: 'clarify', message: expect.stringContaining('one to eight') });
  expect(await interpret(request, 'What was the longest trip in this view?',
    { ...root, filters: { text: 'no matching trip' } }))
    .toEqual({ outcome: 'answer', message: expect.stringContaining('No trips matched.') });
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

test('dashboard edits return exact ordered actions against the tentative query', async ({ request }) => {
  const context: DashboardQuery = { ...root, page: 3, sort: 'duration_asc',
    filters: { station: 'market', dateFrom: '2026-06-01', dateTo: '2026-06-30', dayType: 'weekend' } };
  const filters = (patch: object) => ({ kind: 'set_filters', patch });
  const page = (value: number) => ({ kind: 'set_page', page: value });
  const sort = (value: string) => ({ kind: 'set_sort', sort: value });
  const trend = (mode: string) => ({ kind: 'set_trend_mode', mode });
  for (const [prompt, actions] of [
    ['Show weekend rides from downtown stations in June then sort by duration descending then go to page two.',
      [filters({ dateFrom: '2026-06-01', dateTo: '2026-06-30', station: 'downtown', dayType: 'weekend' }), sort('duration_desc'), page(2)]],
    ['Sort by duration descending and go to page two', [sort('duration_desc'), page(2)]],
    ['Sort by duration descending, then next page.', [sort('duration_desc'), page(2)]],
    ['Put the shortest rides first.', [sort('duration_asc')]],
    ['Go to page 125.', [page(125)]],
    ['Next page for these results, please.', [page(4)]],
    ['Back one page and keep everything else.', [page(2)]],
    ['Switch to bars.', [trend('bar')]],
    ['Use the line chart.', [trend('line')]],
    ['Show trips that arrived at Union.', [filters({ destinationStation: 'union' })]],
    ['Show trips from Union to Market.', [filters({ station: 'union', destinationStation: 'market' })]],
    ['Only rides that lasted at least 20 minutes.', [filters({ minDurationMinutes: 20 })]],
    ['June 1–14 and text Central', [filters({ dateFrom: '2026-06-01', dateTo: '2026-06-14', text: 'Central' })]],
    ['Search for “Monday then switch to bars”.', [filters({ text: 'Monday then switch to bars' })]],
    ['Search for “Monday then count trips”.', [filters({ text: 'Monday then count trips' })]],
    ['Search for ‘Market’ in the trip table.', [filters({ text: 'Market' })]],
    ['Clear the minimum duration filter.', [filters({ minDurationMinutes: null })]],
    ['Clear the arrival station filter.', [filters({ destinationStation: null })]],
    ['Keep everything except weekends.', [filters({ dayType: null })]],
    ['Clear all filters.', [{ kind: 'clear_filters' }]],
  ] as const) {
    expect(await interpret(request, prompt, context), prompt).toEqual({ outcome: 'actions', actions });
  }
  expect(await interpret(request, 'And that were on Monday', { ...root, filters: { station: 'market' } }))
    .toEqual({ outcome: 'actions', actions: [filters({ dayOfWeek: 'monday' })] });

  for (const [prompt, query] of [
    ['Previous page.', root],
    ['And Fridays too.', context],
    ['Show trips that arrived at Union or Market.', context],
    ['Sort by duration descending, then show trips from Market to Unknown.', context],
    ['Show Union trips that lasted at least 2O minutes.', context],
  ] as const) {
    expect(await interpret(request, prompt, query), prompt)
      .toEqual({ outcome: 'clarify', message: expect.any(String) });
  }
  expect(await interpret(request, 'Please don’t clear any filters yet.', context))
    .toEqual({ outcome: 'unsupported', message: expect.any(String) });
});

test('adoption records UI and chat, deduplicates replay, and rejects conflicting or private data', async ({ request }) => {
  const path = '/api/analytics/interactions';
  const sessionId = crypto.randomUUID();
  const ui = {
    interactionId: crypto.randomUUID(),
    sessionId,
    occurredAt: '2026-06-08T12:00:00.123Z',
    templateId: 'bike-share',
    source: 'ui',
    actionKinds: ['set_filters'],
  };
  const chat = {
    ...ui,
    interactionId: crypto.randomUUID(),
    occurredAt: '2026-06-08T13:00:00Z',
    source: 'chat',
    actionKinds: ['set_filters', 'set_page'],
    fromSuggestion: true,
  };

  for (const event of [ui, chat, { ...ui, occurredAt: '2026-06-08T12:00:00.123000000+00:00' }])
    expect((await request.post(path, { data: event })).status()).toBe(204);

  const conflict = await request.post(path, { data: { ...ui, actionKinds: ['clear_filters'] } });
  expect(conflict.status()).toBe(409);
  expect((await conflict.json()).code).toBe('event_conflict');

  for (const invalid of [
    { ...ui, prompt: 'This must never be saved' },
    { ...ui, fromSuggestion: false },
    { ...chat, fromSuggestion: null },
    { ...ui, actionKinds: ['set_filters', 'set_filters'] },
    { ...ui, actionKinds: ['unknown_action'] },
    { ...ui, occurredAt: '2026-06-08T08:00:00-04:00' },
  ]) {
    expect((await request.post(path, { data: invalid })).status()).toBe(422);
  }

  const report = await request.get('/api/analytics/report', {
    params: { sessionId, from: '2026-06-08T12:00:00.123Z', to: '2026-06-08T13:00:00Z' },
  });
  expect(report.status()).toBe(200);
  expect(await report.json()).toEqual({
    totalInteractions: 1, bySource: { ui: 1, chat: 0 },
    bySourceAndAction: { ui: { set_filters: 1 }, chat: {} },
    activeSessions: 1, chatSessions: 0, chatInteractionShare: 0, chatSessionShare: 0, chatFromSuggestion: 0,
  });
  const reversed = await request.get('/api/analytics/report', {
    params: { from: '2026-06-09T00:00:00Z', to: '2026-06-08T00:00:00Z' },
  });
  expect(reversed.status()).toBe(422);
});
