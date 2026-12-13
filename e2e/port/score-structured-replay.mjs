import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { normalizeFilters } from '../../frontend/src/dashboard/actions.ts';
import { initialDashboard } from '../inference/conversation-cases.mjs';
import { countTrips, executePlan } from '../inference/conversation-actions.mjs';
import { filterCatalog } from '../inference/filter-decisions.mjs';
import { applyIntent } from '../inference/intent-contract.mjs';
import {
  blindRouterHoldout, compactRouterHoldout, countContextHoldout, countContextReplay, routingReplay,
} from '../inference/intent-cases.mjs';
import { advanceDashboard, createStructuredEvaluator, dashboardSnapshot, summarizeTrials } from './structured-eval-api.mjs';

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const groups = { routingReplay, routingHoldout: countContextReplay, countContextHoldout, compactRouterHoldout, blindRouterHoldout };
const requested = Object.values(groups).flat().flatMap(chat => chat.turns)
  .reduce((sum, entry) => sum + (entry.critical ? 3 : 1), 0);
if (requested !== 105) throw new Error(`Expected 105 trials, got ${requested}.`);

function expected(entry, state, previousCount) {
  return entry.intent
    ? applyIntent(catalog, dataset, state, entry.intent, [], true, previousCount)
    : executePlan(catalog, dataset, state, { outcome: entry.outcome ?? 'actions', steps: entry.steps ?? [] });
}

function observe(input, response) {
  const output = response.output;
  if (!response.healthy) return { state: dashboardSnapshot(input), outcome: 'api_error' };
  const after = advanceDashboard(input, output);
  const state = dashboardSnapshot(after);
  if (output.outcome === 'actions') {
    return { outcome: isDeepStrictEqual(dashboardSnapshot(input), state) ? 'no_change' : 'actions', state };
  }
  if (output.outcome === 'answer' && output.countFilters != null) {
    const count = Number(output.message?.split(' ', 1)[0]);
    const countText = count === 1 ? '1 trip matches those filters.' : `${count} trips match those filters.`;
    return {
      outcome: 'read_only',
      count: Number.isSafeInteger(count) && count >= 0 && output.message === countText ? count : null,
      countFilters: normalizeFilters(output.countFilters),
      state,
    };
  }
  return { outcome: output.outcome, state };
}

function reply(response, observed) {
  if (!response.healthy) return undefined;
  if (response.output.message) return response.output.message;
  if (observed.outcome === 'no_change') return 'The dashboard already shows that view.';
  return [...new Set((response.output.actions ?? []).map(action => {
    switch (action.kind) {
      case 'set_filters': return `Updated filters. ${countTrips(dataset, observed.state.filters)} matching trips.`;
      case 'clear_filters': return 'Cleared filters.';
      case 'set_sort': return 'Updated duration sort.';
      case 'set_page': return `Opened page ${observed.state.page}.`;
      case 'set_trend_mode': return `Changed the trend to ${observed.state.trendMode === 'bar' ? 'bars' : 'a line'}.`;
      case 'open_trip': return `Opened trip #${action.tripId}.`;
      default: throw new Error(`Unknown action ${action.kind}.`);
    }
  }))].join(' ');
}

const evaluate = createStructuredEvaluator();
const results = [];
for (const [group, chats] of Object.entries(groups)) {
  for (const chat of chats) {
    let gold = { ...initialDashboard, ...chat.initial };
    let previousGoldCount = null;
    let live = {
      query: { templateId: 'bike-share', filters: gold.filters, page: gold.page, sort: gold.sort },
      trendMode: gold.trendMode,
      selectedTripId: gold.selectedTripId,
    };
    const history = [];
    for (const [index, entry] of chat.turns.entries()) {
      const target = expected(entry, gold, previousGoldCount);
      const localTarget = expected(entry, dashboardSnapshot(live), live.previousCountFilters ?? null);
      let first;
      for (let repeat = 1; repeat <= (entry.critical ? 3 : 1); repeat++) {
        const request = { message: entry.text, recentMessages: history.slice(-4), dashboard: live };
        const response = await evaluate(request);
        const observed = observe(live, response);
        const exact = isDeepStrictEqual(observed, target);
        const actions = response.output.actions ?? [];
        const unexpectedAction = actions.length > 0 && (
          ['read_only', 'clarify', 'unsupported'].includes(localTarget.outcome)
          || !isDeepStrictEqual(observed.state, localTarget.state)
        );
        const recovered = unexpectedAction && exact;
        const wrongAction = unexpectedAction && !recovered;
        results.push({
          ...response, caseId: `${chat.id}-${index + 1}`, group, repeat, critical: !!entry.critical,
          request, expected: target, expectedLocal: localTarget, observed, exact,
          locallyCorrect: isDeepStrictEqual(observed, localTarget), wrongAction, recovered,
        });
        if (repeat === 1) first = { response, observed };
      }
      gold = target.state;
      if (target.outcome === 'read_only') previousGoldCount = target.countFilters;
      if (first.response.healthy) live = advanceDashboard(live, first.response.output);
      history.push({ role: 'user', text: entry.text });
      const answer = reply(first.response, first.observed);
      if (answer) history.push({ role: 'assistant', text: answer });
    }
  }
}

const matched = trials => ({ passed: trials.filter(trial => trial.exact).length, total: trials.length });
console.log(JSON.stringify({
  ...matched(results),
  first: matched(results.filter(trial => trial.repeat === 1)),
  critical: matched(results.filter(trial => trial.critical)),
  readOnly: matched(results.filter(trial => trial.expected.outcome === 'read_only')),
  previousBlind: matched(results.filter(trial => trial.group === 'blindRouterHoldout')),
  wrongActions: results.filter(trial => trial.wrongAction).length,
  recovered: results.filter(trial => trial.recovered).length,
  apiErrors: results.filter(trial => !trial.healthy).length,
  ...summarizeTrials(results),
  results,
}, null, 2));
if (results.some(trial => !trial.healthy || trial.wrongAction)) process.exitCode = 1;
