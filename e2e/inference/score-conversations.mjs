import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { client, measure } from './eval-foundry.mjs';
import { filterCatalog } from './filter-decisions.mjs';
import { conversations, initialDashboard } from './conversation-cases.mjs';
import {
  conversationRequest, executePlan, parseConversationPlan, shortCircuit, shortCircuitQuestions,
} from './conversation-actions.mjs';

const estimate = Number(process.env.FOUNDRY_EVAL_MONTH_USD);
const maxPairs = conversations.flatMap(set => set.turns).reduce((sum, turn) => sum + (turn.critical ? 3 : 1), 0);
if (process.env.FOUNDRY_PREFLIGHT !== 'verified' || !(estimate > 0 && estimate <= 10) || maxPairs > 48) {
  throw new Error('Confirm the evaluation budget before running up to 144 model calls.');
}

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const questions = shortCircuitQuestions(catalog);
const decision = client('DECISION', '/providers/microsoft/v1/systemone');
const gpt = client('STRUCTURED', '/openai/v1/responses');
const results = [];

async function direct(turn, usage) {
  const response = await gpt(model => conversationRequest(model, catalog, turn));
  usage.push(response.usage);
  return executePlan(catalog, dataset, turn.dashboard, parseConversationPlan(catalog, response.payload));
}

async function trial(turn, provider) {
  let route = provider === 'gpt' ? 'direct' : 'delegate';
  let calls = 0;
  const usage = [];
  const sample = await measure(async () => {
    if (provider === 'hybrid') {
      calls++;
      const picked = await decision(model => ({
        model,
        state: { message: turn.message, recentMessages: turn.recentMessages, dashboard: turn.dashboard },
        questions,
      }));
      usage.push(picked.usage);
      const plan = shortCircuit(questions, picked.payload, catalog, { filters: turn.dashboard.filters });
      if (plan) {
        route = 'fast';
        return { observed: executePlan(catalog, dataset, turn.dashboard, plan) };
      }
    }
    calls++;
    return { observed: await direct(turn, usage) };
  });
  return { ...sample, calls, route, usage };
}

function score(sample, expected, expectedLocal) {
  const passed = isDeepStrictEqual(sample.observed, expected);
  const unintended = sample.observed?.outcome === 'actions' && !isDeepStrictEqual(sample.observed.state, expectedLocal.state);
  return { ...sample, passed, localPassed: isDeepStrictEqual(sample.observed, expectedLocal), unintended: !!unintended };
}

for (const conversation of conversations) {
  let gold = { ...initialDashboard, ...conversation.initial };
  const state = { gpt: gold, hybrid: gold };
  const history = [];
  for (const [index, entry] of conversation.turns.entries()) {
    const label = { outcome: entry.outcome ?? 'actions', steps: entry.steps ?? [] };
    const expected = executePlan(catalog, dataset, gold, label);
    const inputs = Object.fromEntries(Object.entries(state).map(([provider, dashboard]) => [provider, {
      message: entry.text, recentMessages: history.slice(-4), dashboard,
    }]));
    for (let repeat = 1; repeat <= (entry.critical ? 3 : 1); repeat++) {
      if (results.length) {
        await delay(5000);
      }
      const first = results.length % 2 === 0 ? 'gpt' : 'hybrid';
      const second = first === 'gpt' ? 'hybrid' : 'gpt';
      const current = {};
      for (const provider of [first, second]) {
        const expectedLocal = executePlan(catalog, dataset, inputs[provider].dashboard, label);
        current[provider] = score(await trial(inputs[provider], provider), expected, expectedLocal);
        if (repeat === 1 && current[provider].observed) {
          state[provider] = current[provider].observed.state;
        }
      }
      results.push({
        id: `${conversation.id}-${index + 1}`, critical: !!entry.critical, repeat,
        message: entry.text, inputs, expected, expectedRoute: entry.route, ...current,
      });
    }
    gold = expected.state;
    history.push({ role: 'user', text: entry.text });
  }
}

function summarize(provider) {
  const values = results.map(entry => entry[provider]);
  const first = results.filter(entry => entry.repeat === 1);
  const passed = values.filter(entry => entry.passed).length;
  const calls = values.reduce((total, value) => total + value.calls, 0);
  const prices = values.flatMap(value => value.usage.map(usage => usage.estimatedUsd));
  const estimatedUsd = prices.length === calls && prices.every(Number.isFinite)
    ? prices.reduce((sum, price) => sum + price, 0) : null;
  const times = values.map(value => value.elapsedMs).sort((left, right) => left - right);
  const critical = results.filter(entry => entry.critical);
  const repeated = Map.groupBy(critical, entry => entry.id);
  return {
    passed, total: results.length, locallyCorrect: values.filter(value => value.localPassed).length, firstPass: first.filter(entry => entry[provider].passed).length, firstTotal: first.length,
    unintended: values.filter(value => value.unintended).length,
    invalidOutputs: values.filter(value => value.failure === 'invalid_model_output').length,
    transportFailures: values.filter(value => value.failure && value.failure !== 'invalid_model_output').length,
    criticalPassed: critical.filter(entry => entry[provider].passed).length, criticalTotal: critical.length,
    criticalStability: Object.fromEntries([...repeated].map(([id, trials]) => [id, trials.filter(entry => entry[provider].passed).length])),
    completeConversations: [...Map.groupBy(first, entry => entry.id.slice(0, entry.id.lastIndexOf('-'))).values()]
      .filter(turns => turns.every(entry => entry[provider].passed)).length,
    calls, p95Ms: times[Math.ceil(times.length * 0.95) - 1], estimatedUsd,
    usdPerSuccess: estimatedUsd !== null && passed ? estimatedUsd / passed : null,
    handoffs: values.filter(value => value.route === 'delegate' && value.calls === 2).length,
    gate: passed / results.length >= 0.9 && critical.every(entry => entry[provider].passed)
      && !values.some(value => value.unintended),
  };
}

const labelled = results.filter(entry => entry.expectedRoute !== 'either');
console.log(JSON.stringify({
  fixture: 'model-first-messy-conversations-v1',
  conversations: conversations.length,
  routing: {
    passed: labelled.filter(entry => entry.expectedRoute === entry.hybrid.route && !entry.hybrid.failure).length,
    total: labelled.length,
  },
  summary: { gpt: summarize('gpt'), hybrid: summarize('hybrid') },
  results,
}, null, 2));
