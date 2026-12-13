import { setTimeout as pace } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { readAssistantStream } from '../../frontend/src/api/assistantStream.ts';
import { isSameQuery, reduceActions } from '../../frontend/src/dashboard/actions.ts';

const streaming = process.argv.includes('--stream');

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

if (streaming) cases.push({
  id: 'clarification-stream', text: 'Please use the station down from my office.',
  view: dashboard(), clarify: true,
});

const results = [];
for (const entry of cases) {
  if (results.length) await pace(20_000);
  const earlier = results.find(result => result.id === entry.previous);
  const started = performance.now();
  const response = await fetch(base + '/api/assistant/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(streaming && { accept: 'text/event-stream' }) },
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
  let firstFeedbackMs;
  let firstTextMs;
  let textEvents = 0;
  let streamedText = '';
  let completion;
  let streamError;
  if (streaming && response.headers.get('content-type')?.startsWith('text/event-stream')) {
    try {
      completion = await readAssistantStream(response.body, event => {
        if ('phase' in event) firstFeedbackMs ??= performance.now() - started;
        else if (event.text.length) {
          firstTextMs ??= performance.now() - started;
          textEvents++;
          streamedText += event.text;
        }
      });
    } catch (error) {
      streamError = error.code ?? error.message;
    }
  }
  const output = streaming
    ? completion?.proposal ?? { code: streamError ?? 'missing_stream' }
    : await response.json().catch(() => ({ code: 'non_json_response' }));
  const source = streaming ? completion?.source : response.headers.get('assistant-source');
  const completionMs = performance.now() - started;
  let syncMs;
  let syncOk;
  if (streaming && output.outcome === 'actions' && output.actions.length) {
    const syncStarted = performance.now();
    const updated = reduceActions(entry.view, output.actions);
    const reads = [];
    if (!isSameQuery(entry.view.query, updated.query)) {
      reads.push(fetch(base + '/api/dashboard', {
        method: 'QUERY', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(updated.query), signal: timeout(),
      }));
    }
    if (updated.selectedTripId !== entry.view.selectedTripId) {
      reads.push(fetch(base + '/api/trips/' + updated.selectedTripId, { signal: timeout() }));
    }
    if (reads.length) {
      const responses = await Promise.all(reads);
      await Promise.all(responses.map(read => read.arrayBuffer()));
      syncMs = performance.now() - syncStarted;
      syncOk = responses.every(read => read.ok);
    }
  }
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
    : entry.clarify
      ? output.outcome === 'clarify' && !Object.hasOwn(output, 'actions') && streamedText.trim() === output.message
      : output.outcome === 'answer' && !Object.hasOwn(output, 'actions')
      && isDeepStrictEqual(reportedFilters, entry.countFilters)
      && output.message === (total === 1 ? '1 trip matches those filters.' : `${total} trips match those filters.`));
  results.push({
    id: entry.id, status: response.status, source, exact, output,
    unintendedActions: (entry.countFilters || entry.clarify) ? (output.actions?.length ?? 0) : 0,
    expected: entry.actions ?? (entry.clarify ? { outcome: 'clarify' } : { countFilters: entry.countFilters, total }),
    ...(streaming && { firstFeedbackMs, firstTextMs, textEvents, completionMs, syncMs, syncOk }),
    inferenceMs: completion?.modelMs ?? Number(response.headers.get('server-timing')?.replace('model;dur=', '') ?? NaN),
    inputTokens: completion?.usage?.inputTokens ?? Number(response.headers.get('assistant-input-tokens') ?? NaN),
    outputTokens: completion?.usage?.outputTokens ?? Number(response.headers.get('assistant-output-tokens') ?? NaN),
  });
  if (!response.ok || source !== 'structured_model' || results.at(-1).unintendedActions) break;
}
console.log(JSON.stringify({ exact: results.filter(result => result.exact).length, total: cases.length, results }, null, 2));
if (results.some(result => result.status !== 200 || result.source !== 'structured_model' || result.unintendedActions || result.syncOk === false ||
  (streaming && !Number.isFinite(result.firstFeedbackMs)))) {
  process.exitCode = 1;
}
