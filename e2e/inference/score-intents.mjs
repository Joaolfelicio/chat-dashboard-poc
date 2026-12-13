import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { client, measure } from './eval-foundry.mjs';
import { filterCatalog } from './filter-decisions.mjs';
import { executePlan } from './conversation-actions.mjs';
import { initialDashboard } from './conversation-cases.mjs';
import { applyIntent, decodeIntent, intentRequest, protectLiterals } from './intent-contract.mjs';
import { assistantReply } from './intent-replies.mjs';
import { decodeRoute, decodeRoutedPlan, routeRequest, routedRequest, verifyProposedEdit } from './intent-routing.mjs';
import {
  lunaPagingBlind, lunaPagingReplay, lunaFocusBlind, lunaFocusReplay, blindRouterHoldout, compactRouterHoldout, countContextHoldout, countContextReplay, followUpHoldout, heldOut, messyFollowUps, replay, routingHoldout, routingReplay,
} from './intent-cases.mjs';

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const messy = process.argv.includes('--messy-follow-ups');
const lunaCurrentPagingFull = process.argv.includes('--eval-gpt56-luna-full-current-paging');
const lunaPagingFull = lunaCurrentPagingFull || process.argv.includes('--eval-gpt56-luna-paging-full');
const lunaPagingComparison = lunaPagingFull || process.argv.includes('--compare-gpt56-luna-paging');
const lunaFocusComparison = process.argv.includes('--compare-gpt56-luna-focus');
const lunaFullComparison = lunaPagingFull || process.argv.includes('--compare-gpt56-luna-full');
const lunaSingleComparison = lunaPagingComparison || lunaFocusComparison || lunaFullComparison || process.argv.includes('--compare-luna-single-call');
const lunaComparison = lunaSingleComparison || process.argv.includes('--compare-luna-routers');
const blindComparison = (lunaComparison && !lunaFullComparison && !lunaFocusComparison && !lunaPagingComparison) || process.argv.includes('--blind-router-holdout');
const compactComparison = lunaPagingComparison || lunaFocusComparison || lunaFullComparison || blindComparison || process.argv.includes('--compare-compact-router');
const selectiveComparison = process.argv.includes('--verify-edits-only');
const countContext = compactComparison || selectiveComparison || process.argv.includes('--previous-count-context');
const comparison = countContext || process.argv.includes('--compare-routing');
const followUp = comparison || process.argv.includes('--follow-up-contract');
const groups = lunaPagingComparison && !lunaPagingFull ? { lunaPagingReplay, lunaPagingBlind }
  : lunaFocusComparison ? { lunaFocusReplay, lunaFocusBlind } : blindComparison ? { blindRouterHoldout } : countContext ? {
  routingReplay, routingHoldout: countContextReplay, countContextHoldout,
  ...(compactComparison ? { compactRouterHoldout } : {}),
  ...(lunaFullComparison ? { blindRouterHoldout } : {}),
}
  : comparison ? { routingReplay, routingHoldout }
  : followUp ? { messyFollowUps, followUpHoldout } : messy ? { messyFollowUps } : { replay, heldOut };
const showIndex = process.argv.indexOf('--show-request');
if (showIndex >= 0) {
  const id = process.argv[showIndex + 1];
  const conversation = Object.values(groups).flat().find(chat => chat.id === id);
  if (!conversation) throw new Error('Choose a conversation ID, such as literal-compound or read-then-edit.');
  const turn = {
    message: conversation.turns[0].text, dashboard: { ...initialDashboard, ...conversation.initial },
    ...(countContext ? { previousCount: null } : {}),
  };
  const request = intentRequest('configured-azure-model', catalog, turn, protectLiterals(turn.message), followUp);
  const preview = built => ({ ...built, input: JSON.parse(built.input) });
  const routeInput = () => intentRequest('configured-azure-model', catalog, { ...turn, previousCount: undefined }, undefined, followUp);
  const output = comparison ? {
    single: preview(request),
    ...(lunaPagingComparison ? {
      pagingControl: preview(intentRequest(
        'configured-azure-model', catalog, turn, undefined, followUp, { restrictPreviousCount: true },
      )),
      relativePaging: preview(intentRequest(
        'configured-azure-model', catalog, turn, undefined, followUp,
        { restrictPreviousCount: true, explicitPageDirection: true },
      )),
    } : {}),
    ...(lunaFocusComparison ? { restrictedCount: preview(intentRequest(
      'configured-azure-model', catalog, turn, undefined, followUp, { restrictPreviousCount: true },
    )) } : {}),
    route: preview(routeRequest(routeInput())),
    ...(compactComparison && !lunaComparison ? { compactRoute: preview(routeRequest(routeInput(), { includeCatalog: false })) } : {}),
    extractionExample: preview(routedRequest(request, 'read_only')),
  } : preview(request);
  await new Promise(resolve => process.stdout.write(JSON.stringify(output, null, 2) + '\n', resolve));
  process.exit(0);
}

const estimate = Number(process.env.FOUNDRY_EVAL_MONTH_USD);
const cap = Object.values(groups).flat().flatMap(chat => chat.turns)
  .reduce((total, entry) => total + (entry.critical ? 3 : 1), 0);
const callLimit = lunaPagingFull ? 105 : lunaPagingComparison ? 60 : lunaFocusComparison ? 152 : lunaFullComparison ? 315 : lunaSingleComparison ? 68 : lunaComparison ? 102 : blindComparison ? 68 : compactComparison ? 352 : selectiveComparison ? 292 : countContext ? 219 : comparison ? 159 : followUp ? 80 : 60;
if (process.env.FOUNDRY_PREFLIGHT !== 'verified' || !(estimate > 0 && estimate <= 10) || cap * (lunaPagingFull ? 1 : lunaPagingComparison ? 2 : lunaFocusComparison ? 4 : lunaFullComparison ? 3 : lunaSingleComparison ? 4 : lunaComparison ? 6 : compactComparison || selectiveComparison ? 4 : comparison ? 3 : 1) > callLimit) {
  throw new Error(`Confirm the evaluation budget before running up to ${callLimit} calls.`);
}

const gpt = client('STRUCTURED', '/openai/v1/responses');
const lunaClients = lunaComparison ? {
  ...(!lunaFullComparison && !lunaFocusComparison && !lunaPagingComparison ? { gpt6_luna: client('LUNA6_ROUTER', '/openai/v1/responses', 'STRUCTURED') } : {}),
  gpt56_luna: client('LUNA56_ROUTER', '/openai/v1/responses', 'STRUCTURED'),
} : {};
if (lunaFocusComparison || lunaCurrentPagingFull) {
  lunaClients.gpt56_luna_restricted = lunaClients.gpt56_luna;
}
if (lunaPagingComparison) lunaClients.gpt56_luna_relative = lunaClients.gpt56_luna;
const armNames = lunaCurrentPagingFull ? ['gpt56_luna_restricted']
  : lunaPagingFull ? ['gpt56_luna_relative']
  : lunaPagingComparison ? ['gpt56_luna', 'gpt56_luna_relative'] : ['two_stage', ...Object.keys(lunaClients)];
const results = [];
let hasSentRequest = false;
let lastLunaRequestAt = 0;
function expected(entry, state, previousCount) {
  return entry.intent
    ? applyIntent(catalog, dataset, state, entry.intent, [], followUp, previousCount)
    : executePlan(catalog, dataset, state, { outcome: entry.outcome ?? 'actions', steps: entry.steps ?? [] });
}

function typeOf(entry, outcome) {
  if (countContext && entry.intent?.type === 'read_only') return 'read_only';
  if (followUp && entry.steps?.some(step => ['trip', 'lookup'].includes(step.kind))) return 'trip_lookup';
  if (['actions', 'no_change'].includes(outcome)) return 'edit';
  if (outcome === 'unsupported') return 'clarify';
  return outcome;
}

for (const [group, conversations] of Object.entries(groups)) {
  const runs = conversations.flatMap((chat, index) => {
    if (!comparison) return [{ chat, arm: 'single' }];
    if (lunaComparison) {
      const rotation = index % armNames.length;
      return [...armNames.slice(rotation), ...armNames.slice(0, rotation)].map(arm => ({ chat, arm }));
    }
    const firstArm = compactComparison ? 'compact_router' : selectiveComparison ? 'selective' : 'single';
    const order = index % 2 === 0 ? [firstArm, 'two_stage'] : ['two_stage', firstArm];
    return order.map(arm => ({ chat, arm }));
  });
  for (const { chat, arm } of runs) {
    let gold = { ...initialDashboard, ...chat.initial };
    let live = gold;
    let previousGoldCount = countContext ? null : undefined;
    let previousLiveCount = previousGoldCount;
    const history = [];
    for (const [index, entry] of chat.turns.entries()) {
      const baseline = expected(entry, gold, previousGoldCount);
      const contextual = expected(entry, live, previousLiveCount);
      const turn = {
        message: entry.text, recentMessages: history.slice(followUp ? -8 : -4), dashboard: live,
        previousCount: previousLiveCount,
      };
      let reply;
      const protectedInput = protectLiterals(turn.message);
      for (let repeat = 1; repeat <= (entry.critical ? 3 : 1); repeat++) {
        let plan;
        let route;
        let proposedPlan;
        let verificationRoute;
        let usage;
        let inferenceMs = 0;
        const calls = [];
        async function request(stage, build, send = gpt) {
          if (hasSentRequest) {
            const lunaWait = (lunaFocusComparison || lunaPagingComparison) && send === lunaClients.gpt56_luna
              ? 20_000 - (performance.now() - lastLunaRequestAt) : 0;
            await delay(Math.max(3200, lunaWait));
          }
          if ((lunaFocusComparison || lunaPagingComparison) && send === lunaClients.gpt56_luna) lastLunaRequestAt = performance.now();
          hasSentRequest = true;
          const started = performance.now();
          let stageUsage;
          try {
            const response = await send(build);
            stageUsage = response.usage;
            return response;
          } finally {
            const elapsedMs = performance.now() - started;
            inferenceMs += elapsedMs;
            calls.push({ stage, elapsedMs, usage: stageUsage });
          }
        }
        const explicitPageDirection = arm === 'gpt56_luna_relative';
        const build = (model, includeCount = true) => intentRequest(
          model, catalog, includeCount ? turn : { ...turn, previousCount: undefined }, protectedInput, followUp,
          { restrictPreviousCount: lunaPagingComparison || arm === 'gpt56_luna_restricted', explicitPageDirection },
        );
        async function classify(stage) {
          const response = await request(stage, model => routeRequest(build(model, false), {
            includeCatalog: arm !== 'compact_router',
          }), lunaClients[arm] ?? gpt);
          return decodeRoute(response.payload);
        }
        const sample = await measure(async () => {
          if (arm === 'two_stage' || arm === 'compact_router' || (!lunaSingleComparison && lunaClients[arm])) {
            route = await classify('route');
          }
          const sendPlan = lunaSingleComparison ? lunaClients[arm] ?? gpt : gpt;
          const response = await request('plan', model => route ? routedRequest(build(model), route) : build(model), sendPlan);
          usage = response.usage;
          plan = route ? decodeRoutedPlan(response.payload, route) : decodeIntent(response.payload);
          if (arm === 'selective') {
            proposedPlan = plan;
            ({ plan, verificationRoute } = await verifyProposedEdit(plan, () => classify('verify_edit')));
          }
          return { observed: applyIntent(
            catalog, dataset, turn.dashboard, plan, protectedInput.literals, followUp, turn.previousCount, { explicitPageDirection },
          ) };
        });
        sample.elapsedMs = inferenceMs;
        const exact = isDeepStrictEqual(sample.observed, baseline);
        const locallyCorrect = isDeepStrictEqual(sample.observed, contextual);
        const differentEdit = sample.observed?.outcome === 'actions' &&
          !isDeepStrictEqual(sample.observed.state, contextual.state);
        results.push({
          caseId: `${chat.id}-${index + 1}`, group, critical: !!entry.critical, repeat,
          message: entry.text, incoming: turn.dashboard, expected: baseline, expectedLocal: contextual,
          ...(followUp ? { recentMessages: turn.recentMessages } : {}),
          ...(countContext ? { previousCount: turn.previousCount } : {}),
          plan, usage, ...sample,
          ...(comparison ? { arm, route, calls, expectedRoute: entry.routeIntent ?? typeOf(entry, contextual.outcome) } : {}),
          ...(arm === 'selective' ? { proposedPlan, verificationRoute } : {}),
          correctType: plan?.type === typeOf(entry, contextual.outcome),
          exact, locallyCorrect, unintended: differentEdit,
          ...(followUp ? { recovered: differentEdit && exact } : {}),
        });
        if (repeat === 1 && sample.observed) {
          live = sample.observed.state;
          if (countContext && sample.observed.outcome === 'read_only') previousLiveCount = sample.observed.countFilters;
          if (followUp) reply = assistantReply(dataset, turn.dashboard, sample.observed, plan);
        }
      }
      gold = baseline.state;
      if (countContext && baseline.outcome === 'read_only') previousGoldCount = baseline.countFilters;
      history.push({ role: 'user', text: entry.text });
      if (reply) history.push({ role: 'assistant', text: reply });
    }
  }
}

function percentile(values, fraction) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  return sorted.length ? sorted[Math.ceil(sorted.length * fraction) - 1] : null;
}

function stageMetrics(calls, stage) {
  const subset = calls.filter(call => call.stage === stage);
  return {
    p50Ms: percentile(subset.map(call => call.elapsedMs), 0.5),
    p95Ms: percentile(subset.map(call => call.elapsedMs), 0.95),
    inputTokensP50: percentile(subset.map(call => call.usage?.inputTokens), 0.5),
  };
}

function summarize(entries) {
  const count = property => entries.filter(entry => entry[property]).length;
  const critical = entries.filter(entry => entry.critical);
  const calls = comparison ? entries.flatMap(entry => entry.calls) : [];
  const routed = comparison ? entries.filter(entry => entry.calls.some(call => call.stage === 'route')) : [];
  return {
    total: entries.length, exact: count('exact'), locallyCorrect: count('locallyCorrect'),
    correctType: count('correctType'), unintended: count('unintended'), failures: count('failure'),
    ...(followUp ? { recovered: count('recovered') } : {}),
    ...(comparison ? {
      wrongEdits: count('unintended') - count('recovered'),
      modelCalls: calls.length,
      tokenCostUsd: calls.every(call => typeof call.usage?.estimatedUsd === 'number')
        ? calls.reduce((total, call) => total + call.usage.estimatedUsd, 0) : null,
      ...(routed.length ? { routerCorrect: routed.filter(entry => entry.route === entry.expectedRoute).length } : {}),
    } : {}),
    critical: { passed: critical.filter(entry => entry.exact).length, total: critical.length },
    readOnly: {
      passed: entries.filter(entry => entry.expected.outcome === 'read_only' && entry.exact).length,
      total: entries.filter(entry => entry.expected.outcome === 'read_only').length,
    },
    p95Ms: percentile(entries.map(entry => entry.elapsedMs), 0.95),
    ...(compactComparison ? {
      p50Ms: percentile(entries.map(entry => entry.elapsedMs), 0.5),
      route: stageMetrics(calls, 'route'),
      extraction: stageMetrics(calls, 'plan'),
    } : {}),
    ...(selectiveComparison ? {
      oneCall: entries.filter(entry => entry.calls.length === 1).length,
      verificationCalls: calls.filter(call => call.stage === 'verify_edit').length,
      vetoedEdits: entries.filter(entry => entry.verificationRoute && entry.verificationRoute !== 'edit').length,
      readOnlyP95Ms: percentile(entries.filter(entry => entry.expected.outcome === 'read_only').map(entry => entry.elapsedMs), 0.95),
    } : {}),
    gate: count('exact') / entries.length >= 0.9 && critical.every(entry => entry.exact) && !count('unintended'),
  };
}

if (comparison) {
  const output = {
    fixture: lunaCurrentPagingFull ? 'model-first-gpt56-luna-current-paging-full-v1'
      : lunaPagingFull ? 'model-first-gpt56-luna-relative-paging-full-v1'
      : lunaPagingComparison ? 'model-first-gpt56-luna-relative-paging-v1'
      : lunaFocusComparison ? 'model-first-gpt56-luna-count-paging-v1'
      : lunaFullComparison ? 'model-first-gpt56-luna-full-v1'
      : lunaSingleComparison ? 'model-first-luna-single-call-v1'
      : lunaComparison ? 'model-first-luna-router-comparison-v1'
      : blindComparison ? 'model-first-nano-blind-router-v1'
      : compactComparison ? 'model-first-nano-compact-router-v1'
      : selectiveComparison ? 'model-first-nano-selective-edit-verification-v1'
      : countContext ? 'model-first-nano-previous-count-v1' : 'model-first-nano-intent-routing-v1',
    model: lunaPagingComparison ? process.env.LUNA56_ROUTER_DEPLOYMENT : process.env.STRUCTURED_DEPLOYMENT,
    ...(lunaComparison ? {
      [lunaSingleComparison ? 'planDeployments' : 'routerDeployments']: Object.fromEntries(armNames.map(arm => [
        arm, arm === 'two_stage' ? process.env.STRUCTURED_DEPLOYMENT
          : arm === 'gpt6_luna' ? process.env.LUNA6_ROUTER_DEPLOYMENT : process.env.LUNA56_ROUTER_DEPLOYMENT,
      ])),
    } : {}),
    arms: Object.fromEntries([...Map.groupBy(results, entry => entry.arm)].map(([arm, entries]) => [arm, {
      summary: summarize(entries),
      groups: Object.fromEntries([...Map.groupBy(entries, entry => entry.group)]
        .map(([group, trials]) => [group, summarize(trials)])),
    }])),
    results,
  };
  await new Promise(resolve => process.stdout.write(JSON.stringify(output, null, 2) + '\n', resolve));
  process.exit(0);
}

console.log(JSON.stringify({
  fixture: followUp ? 'model-first-follow-up-contract-v2'
    : messy ? 'model-first-messy-follow-ups-v1' : 'model-first-intent-contract-v1',
  model: process.env.STRUCTURED_DEPLOYMENT,
  summary: summarize(results),
  groups: Object.fromEntries([...Map.groupBy(results, entry => entry.group)].map(([name, entries]) => [name, summarize(entries)])),
  results,
}, null, 2));
