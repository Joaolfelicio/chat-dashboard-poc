import { client, measure } from './eval-foundry.mjs';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { filterCatalog, applyInterpretation } from './filter-decisions.mjs';
import { hybridCases } from './hybrid-cases.mjs';
import { fromStructured, resolveRoute, routeWithDecision, routingQuestions } from './hybrid-filters.mjs';

const estimate = Number(process.env.FOUNDRY_EVAL_MONTH_USD);
const cases = hybridCases();
if (process.env.FOUNDRY_PREFLIGHT !== 'verified' || !(estimate > 0 && estimate <= 10) || cases.length > 40) {
  throw new Error('Confirm the evaluation budget before running up to 120 model calls.');
}
const { stations } = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(stations, true);
const questions = routingQuestions(catalog);

const decision = client('DECISION', '/providers/microsoft/v1/systemone');
const structured = client('STRUCTURED', '/openai/v1/responses');

function score(entry, observed, elapsedMs, calls, usage, failure) {
  const unintended = observed?.outcome === 'actions' && Object.entries(observed.patch).some(([field, value]) =>
    !entry.expected.patch || !Object.hasOwn(entry.expected.patch, field) || entry.expected.patch[field] !== value);
  return {
    observed, elapsedMs, calls, failure, passed: isDeepStrictEqual(observed, entry.expected), unintended: !!unintended,
    state: observed && applyInterpretation(entry, observed),
    usage: usage.filter(Boolean),
  };
}

const results = [];
for (const entry of cases) {
  if (results.length) {
    await delay(5000);
  }
  const routed = await measure(() => routeWithDecision(catalog, questions, entry, decision));
  const handoff = routed.route === 'handoff';
  const hybrid = routed.failure ? routed : await measure(() => resolveRoute(catalog, entry, routed, structured));
  const direct = await measure(() => fromStructured(catalog, entry, structured));
  // Reuse the identical Decision response to measure the no-handoff baseline.
  results.push({
    ...entry, observedRoute: routed.route, routingPassed: routed.route === entry.route,
    decision: score(entry, routed.decisionOnly, routed.elapsedMs, 1, [routed.usage], routed.failure),
    structured: score(entry, direct.observed, direct.elapsedMs, 1, [direct.usage], direct.failure),
    hybrid: score(entry, hybrid.observed, routed.elapsedMs + (handoff ? hybrid.elapsedMs : 0),
      handoff ? 2 : 1, [routed.usage, handoff && hybrid.usage], hybrid.failure),
  });
}

function summarize(provider) {
  const values = results.map(entry => entry[provider]);
  const times = values.map(entry => entry.elapsedMs).sort((left, right) => left - right);
  const passed = values.filter(entry => entry.passed).length;
  const critical = results.filter(entry => entry.critical);
  const criticalPassed = critical.filter(entry => entry[provider].passed).length;
  const unintended = values.filter(entry => entry.unintended).length;
  const calls = values.reduce((sum, entry) => sum + entry.calls, 0);
  const charges = values.flatMap(entry => entry.usage.map(usage => usage.estimatedUsd));
  const estimatedUsd = charges.length === calls && charges.every(Number.isFinite)
    ? charges.reduce((sum, amount) => sum + amount, 0) : null;
  return {
    passed, total: values.length, criticalPassed, criticalTotal: critical.length, unintended, calls,
    failures: values.filter(entry => entry.failure).length,
    p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    estimatedUsd, usdPerSuccess: estimatedUsd !== null && passed ? estimatedUsd / passed : null,
    gate: passed / values.length >= 0.9 && criticalPassed === critical.length && unintended === 0,
  };
}

const routes = Object.fromEntries([...Map.groupBy(results, entry => entry.route)].map(([route, entries]) =>
  [route, { total: entries.length, passed: entries.filter(entry => entry.routingPassed).length }]));
console.log(JSON.stringify({
  fixture: 'model-first-hybrid-v1',
  actualCalls: results.length * 2 + results.filter(entry => entry.observedRoute === 'handoff').length,
  routes,
  summary: Object.fromEntries(['decision', 'structured', 'hybrid'].map(provider => [provider, summarize(provider)])),
  cases: results,
}, null, 2));
