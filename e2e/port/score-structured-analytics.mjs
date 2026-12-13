import { setTimeout as pace } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { conversations } from './structured-analytics-cases.mjs';

const base = 'http://127.0.0.1:18102';
const cap = 24;
const requested = conversations.flatMap(chat => chat.turns).reduce((total, turn) => total + (turn.repeats ?? 1), 0);
if (requested !== cap) throw new Error(`Expected exactly ${cap} trials, got ${requested}.`);

function assess(turn, output) {
  const actions = output.actions ?? [];
  if (turn.trip) return output.outcome === 'actions' &&
    isDeepStrictEqual(actions, [{ kind: 'open_trip', tripId: turn.trip }]);
  if (actions.length) return false;
  if (turn.clarify) return output.outcome === 'clarify';
  if (output.outcome !== 'answer') return false;
  if (turn.ranked) return isDeepStrictEqual(output.rankedTripIds, turn.ranked);
  return turn.counts.every(fragment => output.message?.includes(fragment));
}

function advance(dashboard, output) {
  const next = structuredClone(dashboard);
  if (output.outcome === 'answer') next.rankedTripIds = output.rankedTripIds;
  else next.rankedTripIds = undefined;
  for (const action of output.actions ?? []) {
    switch (action.kind) {
      case 'set_filters':
        next.query.filters = { ...next.query.filters, ...action.patch };
        next.query.page = 1;
        break;
      case 'clear_filters':
        next.query.filters = {};
        next.query.page = 1;
        break;
      case 'set_sort':
        next.query.sort = action.sort;
        next.query.page = 1;
        break;
      case 'set_page':
        next.query.page = action.page;
        break;
      case 'set_trend_mode':
        next.trendMode = action.mode;
        break;
      case 'open_trip':
        next.selectedTripId = next.lastOpenedTripId = action.tripId;
        break;
      default:
        throw new Error(`Unknown API action ${action.kind}.`);
    }
  }
  return next;
}

const results = [];
for (const chat of conversations) {
  let dashboard = {
    query: { templateId: 'bike-share', filters: chat.filters, page: 2, sort: 'duration_desc' },
    trendMode: 'line',
    selectedTripId: null,
  };
  const history = [];
  for (const [index, turn] of chat.turns.entries()) {
    let first;
    for (let repeat = 1; repeat <= (turn.repeats ?? 1); repeat++) {
      if (results.length) await pace(20_000);
      let response;
      let output;
      try {
        response = await fetch(base + '/api/assistant/interpret', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message: turn.prompt, recentMessages: history.slice(-4), dashboard }),
          signal: AbortSignal.timeout(12_000),
        });
        output = await response.json();
      } catch {
        output = { code: 'unavailable_api_response' };
      }
      const source = response?.headers.get('assistant-source');
      const healthy = response?.ok === true && source === 'structured_model';
      const actions = output.actions ?? [];
      const wrongAction = actions.some(action => action.kind !== 'open_trip' || action.tripId !== turn.trip);
      results.push({
        conversation: chat.id, turn: index + 1, repeat, prompt: turn.prompt,
        expected: turn, incoming: dashboard, recentMessages: history.slice(-4), output,
        status: response?.status, source, healthy, exact: healthy && assess(turn, output), wrongAction,
        inferenceMs: Number(response?.headers.get('server-timing')?.replace('model;dur=', '') ?? NaN),
        inputTokens: Number(response?.headers.get('assistant-input-tokens') ?? NaN),
        outputTokens: Number(response?.headers.get('assistant-output-tokens') ?? NaN),
      });
      if (repeat === 1) first = output;
    }
    dashboard = advance(dashboard, first);
    const reply = first.message ?? first.actions?.map(action =>
      action.kind === 'open_trip' ? `Opened trip #${action.tripId}.` : `Applied ${action.kind}.`
    ).join(' ');
    history.push({ role: 'user', text: turn.prompt });
    if (reply) history.push({ role: 'assistant', text: reply });
  }
}
const firstTrials = results.filter(trial => trial.repeat === 1);
console.log(JSON.stringify({
  exact: results.filter(trial => trial.exact).length,
  total: results.length,
  firstExact: firstTrials.filter(trial => trial.exact).length,
  firstTotal: firstTrials.length,
  wrongActions: results.filter(trial => trial.wrongAction).length,
  apiErrors: results.filter(trial => !trial.healthy).length,
  results,
}, null, 2));
if (results.some(trial => !trial.healthy || trial.wrongAction)) process.exitCode = 1;
