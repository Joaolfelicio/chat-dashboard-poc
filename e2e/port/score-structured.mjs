import { setTimeout as pace } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const base = 'http://127.0.0.1:18102';
const timeout = () => AbortSignal.timeout(12_000);
const dashboard = (filters = {}, page = 1, sort = 'fixture') => ({
  query: { templateId: 'bike-share', filters, sort, page },
  trendMode: 'line',
  selectedTripId: null,
});
const marketFriday = dashboard({ station: 'market', dayOfWeek: 'friday' });
const centralFriday = { station: 'central', dayOfWeek: 'friday' };
const cases = [
  { id: 'typo', text: 'only rides leavin unon', view: dashboard(),
    actions: [{ kind: 'set_filters', patch: { station: 'union' } }] },
  { id: 'compound', text: 'go shortest first and go to next pg', view: dashboard({}, 3),
    actions: [{ kind: 'set_sort', sort: 'duration_asc' }, { kind: 'set_page', page: 2 }] },
  { id: 'back', text: 'same sort, previous pg', view: dashboard({}, 2, 'duration_desc'),
    actions: [{ kind: 'set_page', page: 1 }] },
  { id: 'quoted-search', text: 'search "switch to bars" in the table', view: dashboard(),
    actions: [{ kind: 'set_filters', patch: { text: 'switch to bars' } }] },
  { id: 'exact-lookup', text: 'Open the trip from Market to Union that took 19 minutes.', view: dashboard(),
    actions: [{ kind: 'open_trip', tripId: 729 }] },
  { id: 'temporary-count', text: 'hypothetically Central pickups instead, what would the count be?',
    view: marketFriday, countFilters: centralFriday, total: 21 },
  { id: 'previous-count', text: 'and how many of those lasted at least 20 min?', view: marketFriday,
    previous: 'temporary-count', countFilters: { ...centralFriday, minDurationMinutes: 20 } },
  { id: 'current-view-count', text: 'leave my view. how many here again?', view: marketFriday,
    previous: 'temporary-count', countFilters: marketFriday.query.filters, total: 26 },
];

const results = [];
for (const entry of cases) {
  if (results.length) await pace(20_000);
  const earlier = results.find(result => result.id === entry.previous);
  const response = await fetch(base + '/api/assistant/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      message: entry.text,
      recentMessages: earlier?.output.message ? [
        { role: 'user', text: cases.find(item => item.id === entry.previous).text },
        { role: 'assistant', text: earlier.output.message },
      ] : [],
      dashboard: { ...entry.view, previousCountFilters: earlier?.output.countFilters },
    }),
    signal: timeout(),
  });
  const output = await response.json().catch(() => ({ code: 'non_json_response' }));
  const source = response.headers.get('assistant-source');
  const reportedFilters = Object.fromEntries(
    Object.entries(output.countFilters ?? {}).filter(([, value]) => value != null),
  );
  let total = entry.total;
  if (entry.countFilters && total === undefined) {
    const counted = await fetch(base + '/api/dashboard', {
      method: 'QUERY',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(dashboard(entry.countFilters).query),
      signal: timeout(),
    });
    if (!counted.ok) throw new Error('Could not verify the data-query count.');
    total = (await counted.json()).metrics.matchingTrips;
  }
  const exact = response.ok && source === 'structured_model' && (entry.actions
    ? output.outcome === 'actions' && isDeepStrictEqual(output.actions, entry.actions)
    : output.outcome === 'answer' && !Object.hasOwn(output, 'actions')
      && isDeepStrictEqual(reportedFilters, entry.countFilters)
      && output.message === (total === 1 ? '1 trip matches those filters.' : `${total} trips match those filters.`));
  results.push({
    id: entry.id, status: response.status, source, exact, output,
    unintendedActions: entry.countFilters ? (output.actions?.length ?? 0) : 0,
    expected: entry.actions ?? { countFilters: entry.countFilters, total },
    inferenceMs: Number(response.headers.get('server-timing')?.replace('model;dur=', '') ?? NaN),
    inputTokens: Number(response.headers.get('assistant-input-tokens') ?? NaN),
    outputTokens: Number(response.headers.get('assistant-output-tokens') ?? NaN),
  });
  if (!response.ok || source !== 'structured_model' || results.at(-1).unintendedActions) break;
}
console.log(JSON.stringify({ exact: results.filter(result => result.exact).length, total: cases.length, results }, null, 2));
if (results.some(result => result.status !== 200 || result.source !== 'structured_model' || result.unintendedActions)) {
  process.exitCode = 1;
}
