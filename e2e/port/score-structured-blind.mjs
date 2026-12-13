import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { normalizeFilters } from '../../frontend/src/dashboard/actions.ts';
import { advanceDashboard, createStructuredEvaluator, summarizeTrials } from './structured-eval-api.mjs';

const { conversations } = JSON.parse(await readFile(new URL('./structured-blind-holdout.json', import.meta.url)));
const requested = conversations.flatMap(chat => chat.turns).length;
if (requested !== 16) throw new Error(`Expected 16 blind trials, got ${requested}.`);

function matchesGroups(message, fragments) {
  if (fragments.every(fragment => message?.includes(fragment))) return true;
  // The holdout labels group totals independently. The API renders equal totals as a tie.
  const [left, right] = fragments.map(fragment => fragment.split(' had '));
  if (!left || !right || left[1] !== right[1]) return false;
  const total = Number(left[1]?.split(' ')[0]);
  if (!Number.isSafeInteger(total)) return false;
  return message?.includes(`${left[0]} and ${right[0]} tied at ${total} trips each.`)
    || message?.includes(`${right[0]} and ${left[0]} tied at ${total} trips each.`);
}

function assess(turn, output) {
  const actions = output.actions ?? [];
  if (turn.trip !== undefined) return output.outcome === 'actions' &&
    isDeepStrictEqual(actions, [{ kind: 'open_trip', tripId: turn.trip }]);
  if (actions.length) return false;
  if (turn.clarify) return output.outcome === 'clarify';
  if (output.outcome !== 'answer') return false;
  if (turn.ranked) return isDeepStrictEqual(output.rankedTripIds, turn.ranked);
  if (turn.count !== undefined) {
    const expectedMessage = turn.count === 1 ? '1 trip matches those filters.' : `${turn.count} trips match those filters.`;
    return output.countFilters != null && output.message === expectedMessage
      && isDeepStrictEqual(normalizeFilters(output.countFilters), turn.countFilters);
  }
  return matchesGroups(output.message, turn.counts);
}

const evaluate = createStructuredEvaluator();
const results = [];
for (const chat of conversations) {
  let dashboard = {
    query: { templateId: 'bike-share', filters: chat.filters, page: 1, sort: 'fixture' },
    trendMode: 'line',
    selectedTripId: null,
  };
  const history = [];
  for (const [index, turn] of chat.turns.entries()) {
    const request = { message: turn.prompt, recentMessages: history.slice(-4), dashboard };
    const response = await evaluate(request);
    const actions = response.output.actions ?? [];
    const wrongAction = actions.length > 0 && !isDeepStrictEqual(actions,
      turn.trip === undefined ? [] : [{ kind: 'open_trip', tripId: turn.trip }]);
    results.push({
      ...response, conversation: chat.id, turn: index + 1, request, expected: turn,
      exact: response.healthy && assess(turn, response.output), wrongAction,
    });
    if (response.healthy) dashboard = advanceDashboard(dashboard, response.output);
    const reply = response.output.message ?? actions.map(action =>
      action.kind === 'open_trip' ? `Opened trip #${action.tripId}.` : `Applied ${action.kind}.`
    ).join(' ');
    history.push({ role: 'user', text: turn.prompt });
    if (reply) history.push({ role: 'assistant', text: reply });
  }
}
console.log(JSON.stringify({
  passed: results.filter(trial => trial.exact).length,
  total: results.length,
  wrongActions: results.filter(trial => trial.wrongAction).length,
  apiErrors: results.filter(trial => !trial.healthy).length,
  ...summarizeTrials(results),
  results,
}, null, 2));
if (results.some(trial => !trial.healthy || trial.wrongAction)) process.exitCode = 1;
