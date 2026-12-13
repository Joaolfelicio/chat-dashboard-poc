import { setTimeout as pace } from 'node:timers/promises';
import { normalizeFilters, reduceActions } from '../../frontend/src/dashboard/actions.ts';

const endpoint = 'http://127.0.0.1:18102/api/assistant/interpret';

export function createStructuredEvaluator() {
  let lastStart;
  return async request => {
    if (lastStart !== undefined) {
      await pace(Math.max(0, 20_000 - (performance.now() - lastStart)));
    }
    lastStart = performance.now();
    let response;
    let output;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(12_000),
      });
      output = await response.json();
    } catch {
      output = { code: 'unavailable_api_response' };
    }
    const source = response?.headers.get('assistant-source');
    const timing = response?.headers.get('server-timing')?.replace('model;dur=', '');
    return {
      output,
      status: response?.status,
      source,
      healthy: response?.ok === true && source === 'structured_model',
      inferenceMs: timing ? Number(timing) : null,
      inputTokens: tokenHeader(response, 'input'),
      outputTokens: tokenHeader(response, 'output'),
    };
  };
}

function tokenHeader(response, type) {
  const value = response?.headers.get(`assistant-${type}-tokens`);
  return value == null ? null : Number(value);
}

export function advanceDashboard(dashboard, output) {
  const actions = output.actions ?? [];
  const view = reduceActions(dashboard, actions);
  const opened = actions.findLast(action => action.kind === 'open_trip');
  return {
    ...view,
    rankedTripIds: output.outcome === 'answer' ? output.rankedTripIds : undefined,
    previousCountFilters: output.countFilters === undefined
      ? dashboard.previousCountFilters
      : normalizeFilters(output.countFilters),
    lastOpenedTripId: opened?.tripId ?? view.lastOpenedTripId,
  };
}

export function dashboardSnapshot(dashboard) {
  return {
    filters: normalizeFilters(dashboard.query.filters),
    page: dashboard.query.page,
    sort: dashboard.query.sort,
    trendMode: dashboard.trendMode,
    selectedTripId: dashboard.selectedTripId,
  };
}

export function percentile(values, fraction) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
}

export function summarizeTrials(results) {
  const measured = results.filter(trial => Number.isFinite(trial.inputTokens) &&
    Number.isFinite(trial.outputTokens));
  const inputTokens = measured.reduce((sum, trial) => sum + trial.inputTokens, 0);
  const outputTokens = measured.reduce((sum, trial) => sum + trial.outputTokens, 0);
  const rates = [
    process.env.LUNA56_ROUTER_INPUT_USD_PER_MILLION,
    process.env.LUNA56_ROUTER_OUTPUT_USD_PER_MILLION,
  ];
  const cost = rates.every(rate => rate?.length && Number.isFinite(Number(rate)))
    ? (inputTokens * Number(rates[0]) + outputTokens * Number(rates[1])) / 1_000_000
    : null;
  const timings = results.filter(trial => trial.healthy).map(trial => trial.inferenceMs);
  return {
    p50Ms: percentile(timings, 0.50),
    p95Ms: percentile(timings, 0.95),
    trialsWithUsage: measured.length,
    inputTokens,
    outputTokens,
    estimatedTokenCostUsd: cost,
  };
}
