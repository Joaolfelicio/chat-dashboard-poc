import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { buildCoverageCases, stratifiedCases } from './coverage-cases.mjs';
import {
  applyInterpretation, decisionRequest, filterCatalog, filterQuestions, interpretChoices,
  structuredPlan, structuredRequest, validatePlan,
} from './filter-decisions.mjs';

const provider = process.argv[2];
if (!['decision', 'structured'].includes(provider)) throw new Error('Choose decision or structured.');
const extended = process.argv.includes('--extended');
if (extended && provider !== 'structured') throw new Error('Only the structured model accepts open-ended values.');
const holdout = process.argv.includes('--holdout');
const coverage = process.argv.includes('--coverage');
if (coverage && (extended || holdout)) throw new Error('Run coverage as a separate suite.');
if (holdout && provider !== 'structured') throw new Error('Run the independent holdout with the structured model.');
const fixture = JSON.parse(await readFile(new URL('../../fixtures/evals/model-first-filters-v1.json', import.meta.url)));
const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const robustness = JSON.parse(await readFile(new URL('../../fixtures/evals/model-first-filter-robustness-v1.json', import.meta.url)));
const commonCoverage = coverage ? buildCoverageCases(dataset.stations, false) : [];
const commonIds = new Set(commonCoverage.map(entry => entry.id));
const selectedExtended = coverage && provider === 'structured'
  ? stratifiedCases(buildCoverageCases(dataset.stations, true).filter(entry => !commonIds.has(entry.id)), 32)
  : extended ? fixture.extended : [];
const cases = coverage ? [...stratifiedCases(commonCoverage, 96), ...selectedExtended]
  : [...fixture.cases, ...selectedExtended, ...(holdout ? robustness.cases : [])];
const extendedIds = new Set(selectedExtended.map(entry => entry.id));
const {
  FOUNDRY_ENDPOINT, FOUNDRY_DEPLOYMENT, FOUNDRY_PREFLIGHT, FOUNDRY_EVAL_MONTH_USD,
  FOUNDRY_ENTRA_TOKEN, FOUNDRY_INPUT_USD_PER_MILLION, FOUNDRY_OUTPUT_USD_PER_MILLION,
} = process.env;
const endpoint = new URL(FOUNDRY_ENDPOINT);
const estimate = Number(FOUNDRY_EVAL_MONTH_USD);
if (FOUNDRY_PREFLIGHT !== 'verified' || !(estimate > 0 && estimate <= 10) ||
    !FOUNDRY_ENTRA_TOKEN || !FOUNDRY_DEPLOYMENT || cases.length > (coverage ? 128 : 22) ||
    endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port ||
    endpoint.search || endpoint.hash || endpoint.pathname !== '/' ||
    !['.services.ai.azure.com', '.cognitiveservices.azure.com', '.openai.azure.com'].some(suffix => endpoint.hostname.endsWith(suffix))) {
  throw new Error('Verified preflight and a scoped Foundry configuration are required.');
}

const sharedCatalog = filterCatalog(dataset.stations);
const extendedCatalog = selectedExtended.length ? filterCatalog(dataset.stations, true) : null;
const questions = provider === 'decision' ? filterQuestions(sharedCatalog) : null;
const url = new URL(questions ? '/providers/microsoft/v1/systemone' : '/openai/v1/responses', endpoint);
const results = [];
for (const entry of cases) {
  if (results.length) await delay(coverage && provider === 'structured' ? 3200 : 5000);
  const suite = extendedIds.has(entry.id) ? 'extended'
    : robustness.cases.includes(entry) ? 'holdout' : 'shared';
  const catalog = suite === 'extended' ? extendedCatalog : sharedCatalog;
  const body = JSON.stringify(questions
    ? decisionRequest(FOUNDRY_DEPLOYMENT, questions, entry)
    : structuredRequest(FOUNDRY_DEPLOYMENT, catalog, entry));
  const started = performance.now();
  let observed;
  let usage;
  let modelPlan;
  let failure;
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${FOUNDRY_ENTRA_TOKEN}`, 'content-type': 'application/json' },
      body,
    });
    if (!response.ok) throw new Error(`provider_http_${response.status}`);
    const payload = await response.json();
    usage = payload.usage;
    if (questions) {
      modelPlan = interpretChoices(questions, payload);
    } else {
      const parts = payload.output?.flatMap(item => item.content ?? []) ?? [];
      if (payload.status !== 'completed' || parts.length !== 1 || parts[0].type !== 'output_text') {
        throw new Error('invalid_model_output');
      }
      modelPlan = structuredPlan(catalog, JSON.parse(parts[0].text));
    }
    observed = validatePlan(catalog, modelPlan, entry);
  } catch (error) {
    failure = error.message === 'invalid_model_output' || error.message.startsWith('provider_http_')
      ? error.message : error instanceof SyntaxError ? 'invalid_model_output' : 'provider_transport';
  }
  const elapsedMs = performance.now() - started;
  const passed = isDeepStrictEqual(observed, entry.expected);
  const unintendedChange = observed?.outcome === 'actions' && Object.entries(observed.patch)
    .some(([field, value]) => !entry.expected.patch || !Object.hasOwn(entry.expected.patch, field) ||
      !isDeepStrictEqual(value, entry.expected.patch[field]));
  results.push({
    id: entry.id, group: entry.group, critical: !!entry.critical, suite, passed,
    input: { message: entry.message, filters: entry.filters, page: entry.page ?? 1, recentMessages: entry.recentMessages ?? [] },
    expected: entry.expected, observed, modelPlan, failure, unintendedChange, elapsedMs,
    state: observed && applyInterpretation(entry, observed),
    usage: usage && { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens },
  });
}

function summarize(samples) {
  const times = samples.map(sample => sample.elapsedMs).sort((left, right) => left - right);
  const passed = samples.filter(sample => sample.passed).length;
  const critical = samples.filter(sample => sample.critical);
  const criticalPassed = critical.filter(sample => sample.passed).length;
  const unintended = samples.filter(sample => sample.unintendedChange).length;
  const sumTokens = kind => samples.reduce((total, sample) => total + (sample.usage?.[kind] ?? 0), 0);
  const inputTokens = sumTokens('inputTokens');
  const outputTokens = sumTokens('outputTokens');
  const inputPrice = Number(FOUNDRY_INPUT_USD_PER_MILLION);
  const outputPrice = Number(FOUNDRY_OUTPUT_USD_PER_MILLION);
  return {
    passed, total: samples.length, criticalPassed, criticalTotal: critical.length, unintended,
    failures: samples.filter(sample => sample.failure).length,
    p50Ms: times[Math.ceil(times.length * 0.5) - 1], p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    inputTokens, outputTokens,
    estimatedUsd: inputPrice > 0 && outputPrice > 0
      ? (inputTokens * inputPrice + outputTokens * outputPrice) / 1_000_000 : null,
    gate: passed / samples.length >= 0.9 && criticalPassed === critical.length && unintended === 0,
  };
}

const shared = summarize(results.filter(entry => entry.suite === 'shared'));
const additional = selectedExtended.length ? summarize(results.filter(entry => entry.suite === 'extended')) : undefined;
const robustnessResult = holdout ? summarize(results.filter(entry => entry.suite === 'holdout')) : undefined;
console.log(JSON.stringify({
  fixture: coverage ? 'generated-model-first-filter-coverage-v1' : fixture.version,
  provider, deployment: FOUNDRY_DEPLOYMENT, modelRequests: results.length,
  shared, additional, robustness: robustnessResult,
  coverageGroups: coverage ? Object.fromEntries([...Map.groupBy(results, entry => entry.group)]
    .map(([group, samples]) => [group, summarize(samples)])) : undefined,
  cases: results,
}, null, 2));
if (process.argv.includes('--require-pass') && (!shared.gate || additional?.gate === false || robustnessResult?.gate === false)) process.exitCode = 1;
