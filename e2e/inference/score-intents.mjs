import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { client, measure } from './eval-foundry.mjs';
import { filterCatalog } from './filter-decisions.mjs';
import { executePlan } from './conversation-actions.mjs';
import { initialDashboard } from './conversation-cases.mjs';
import { applyIntent, decodeIntent, intentRequest, protectLiterals } from './intent-contract.mjs';
import { heldOut, messyFollowUps, replay } from './intent-cases.mjs';

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const messy = process.argv.includes('--messy-follow-ups');
const groups = messy ? { messyFollowUps } : { replay, heldOut };
const showIndex = process.argv.indexOf('--show-request');
if (showIndex >= 0) {
  const id = process.argv[showIndex + 1];
  const conversation = Object.values(groups).flat().find(chat => chat.id === id);
  if (!conversation) throw new Error('Choose a conversation ID, such as literal-compound or read-then-edit.');
  const request = intentRequest('configured-azure-model', catalog, {
    message: conversation.turns[0].text, dashboard: { ...initialDashboard, ...conversation.initial },
  });
  console.log(JSON.stringify({ ...request, input: JSON.parse(request.input) }, null, 2));
  process.exit(0);
}

const estimate = Number(process.env.FOUNDRY_EVAL_MONTH_USD);
const cap = Object.values(groups).flat().flatMap(chat => chat.turns)
  .reduce((total, entry) => total + (entry.critical ? 3 : 1), 0);
if (process.env.FOUNDRY_PREFLIGHT !== 'verified' || !(estimate > 0 && estimate <= 10) || cap > 60) {
  throw new Error('Confirm the evaluation budget before running up to 60 calls.');
}

const gpt = client('STRUCTURED', '/openai/v1/responses');
const results = [];
function expected(entry, state) {
  return entry.intent
    ? applyIntent(catalog, dataset, state, entry.intent)
    : executePlan(catalog, dataset, state, { outcome: entry.outcome ?? 'actions', steps: entry.steps ?? [] });
}

function typeOf(outcome) {
  if (['actions', 'no_change'].includes(outcome)) return 'edit';
  if (outcome === 'unsupported') return 'clarify';
  return outcome;
}

for (const [group, conversations] of Object.entries(groups)) {
  for (const chat of conversations) {
    let gold = { ...initialDashboard, ...chat.initial };
    let live = gold;
    const history = [];
    for (const [index, entry] of chat.turns.entries()) {
      const baseline = expected(entry, gold);
      const contextual = expected(entry, live);
      const turn = { message: entry.text, recentMessages: history.slice(-4), dashboard: live };
      const protectedInput = protectLiterals(turn.message);
      for (let repeat = 1; repeat <= (entry.critical ? 3 : 1); repeat++) {
        if (results.length) await delay(3200);
        let plan;
        let usage;
        const sample = await measure(async () => {
          const response = await gpt(model => intentRequest(model, catalog, turn, protectedInput));
          usage = response.usage;
          plan = decodeIntent(response.payload);
          return { observed: applyIntent(catalog, dataset, turn.dashboard, plan, protectedInput.literals) };
        });
        results.push({
          caseId: `${chat.id}-${index + 1}`, group, critical: !!entry.critical, repeat,
          message: entry.text, incoming: turn.dashboard, expected: baseline, expectedLocal: contextual,
          plan, usage, ...sample,
          correctType: plan?.type === typeOf(contextual.outcome),
          exact: isDeepStrictEqual(sample.observed, baseline),
          locallyCorrect: isDeepStrictEqual(sample.observed, contextual),
          unintended: sample.observed?.outcome === 'actions' &&
            !isDeepStrictEqual(sample.observed.state, contextual.state),
        });
        if (repeat === 1 && sample.observed) live = sample.observed.state;
      }
      gold = baseline.state;
      history.push({ role: 'user', text: entry.text });
    }
  }
}

function summarize(entries) {
  const count = property => entries.filter(entry => entry[property]).length;
  const times = entries.map(entry => entry.elapsedMs).sort((left, right) => left - right);
  const critical = entries.filter(entry => entry.critical);
  return {
    total: entries.length, exact: count('exact'), locallyCorrect: count('locallyCorrect'),
    correctType: count('correctType'), unintended: count('unintended'), failures: count('failure'),
    critical: { passed: critical.filter(entry => entry.exact).length, total: critical.length },
    readOnly: {
      passed: entries.filter(entry => entry.expected.outcome === 'read_only' && entry.exact).length,
      total: entries.filter(entry => entry.expected.outcome === 'read_only').length,
    },
    p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    gate: count('exact') / entries.length >= 0.9 && critical.every(entry => entry.exact) && !count('unintended'),
  };
}

console.log(JSON.stringify({
  fixture: messy ? 'model-first-messy-follow-ups-v1' : 'model-first-intent-contract-v1',
  model: process.env.STRUCTURED_DEPLOYMENT,
  summary: summarize(results),
  groups: Object.fromEntries([...Map.groupBy(results, entry => entry.group)].map(([name, entries]) => [name, summarize(entries)])),
  results,
}, null, 2));
