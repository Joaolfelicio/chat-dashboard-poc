import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { countTrips, executePlan } from './conversation-actions.mjs';
import { initialDashboard } from './conversation-cases.mjs';
import { blindRouterHoldout, compactRouterHoldout, routingHoldout, routingReplay } from './intent-cases.mjs';
import { intentRequest } from './intent-contract.mjs';
import { decodeRoute, decodeRoutedPlan, routeRequest, routedRequest, verifyProposedEdit } from './intent-routing.mjs';
import { filterCatalog } from './filter-decisions.mjs';

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const request = intentRequest('structured-nano', catalog, {
  message: 'what if pickup was Central?', dashboard: initialDashboard,
}, undefined, true);
const response = plan => ({ status: 'completed', output: [{ content: [
  { type: 'output_text', text: JSON.stringify({ plan }) },
] }] });
const types = extraction => {
  const schema = extraction.text.format.schema.properties.plan;
  return (schema.anyOf ?? [schema]).map(shape => shape.properties.type.enum[0]).sort();
};

test('the classifier can return only an intent label with no actions', () => {
  const schema = routeRequest(request).text.format.schema.properties.plan;
  assert.deepEqual(Object.keys(schema.properties), ['type']);
  assert.equal(decodeRoute(response({ type: 'read_only' })), 'read_only');
  assert.throws(() => decodeRoute(response({ type: 'edit', steps: [] })), /invalid_model_output/);
  assert.throws(() => decodeRoute(response({ type: 'unknown' })), /invalid_model_output/);
});

test('routing constrains extraction and validates the returned intent independently', () => {
  for (const route of ['read_only', 'trip_lookup', 'edit']) {
    assert.deepEqual(types(routedRequest(request, route)), ['clarify', route].sort());
  }
  assert.deepEqual(types(routedRequest(request, 'clarify')), ['clarify']);
  assert.throws(() => decodeRoutedPlan(response({ type: 'edit', steps: [] }), 'read_only'), /invalid_model_output/);
  assert.throws(() => decodeRoutedPlan(response({ type: 'edit', steps: [] }), 'trip_lookup'), /invalid_model_output/);
  const clarify = { type: 'clarify', reason: 'ambiguous', question: 'Which station?' };
  assert.deepEqual(decodeRoutedPlan(response(clarify), 'read_only'), clarify);
  assert.deepEqual(types(request), ['clarify', 'edit', 'read_only', 'trip_lookup']);
});

test('fresh contrast pairs share their opening turn and the paired run fits its call cap', () => {
  for (let index = 0; index < routingHoldout.length; index += 2) {
    const [first, second] = routingHoldout.slice(index, index + 2);
    assert.deepEqual(first.initial, second.initial);
    assert.deepEqual(first.turns[0], second.turns[0]);
  }
  const totalTrials = [...routingReplay, ...routingHoldout].flatMap(chat => chat.turns)
    .reduce((calls, turn) => calls + (turn.critical ? 3 : 1), 0);
  assert.equal(totalTrials, 53);
  assert.equal(totalTrials * 3, 159);
});

test('selective verification calls the router only for actionable edit proposals', async () => {
  for (const plan of [{ type: 'read_only' }, { type: 'trip_lookup' }, { type: 'clarify' }, { type: 'edit', steps: [] }]) {
    assert.deepEqual(await verifyProposedEdit(plan, () => assert.fail('Unexpected model call')), { plan });
  }

  const plan = { type: 'edit', steps: [{ kind: 'next_page' }] };
  assert.deepEqual(await verifyProposedEdit(plan, async () => 'edit'), { plan, verificationRoute: 'edit' });
  for (const route of ['read_only', 'trip_lookup', 'clarify']) {
    const rejected = await verifyProposedEdit(plan, async () => route);
    assert.equal(rejected.plan.type, 'clarify');
    assert.equal(rejected.verificationRoute, route);
    assert.ok(!('steps' in rejected.plan));
  }
  await assert.rejects(verifyProposedEdit(plan, async () => { throw new Error('provider_transport'); }),
    /provider_transport/);
});

test('compact routing removes only the catalog and leaves extraction context intact', () => {
  const full = routeRequest(request);
  const compact = routeRequest(request, { includeCatalog: false });
  const { filterCatalog, ...routingContext } = JSON.parse(full.input);
  assert.ok(Object.keys(filterCatalog).length > 0);
  assert.deepEqual(JSON.parse(compact.input), routingContext);
  assert.deepEqual({ ...compact, input: full.input }, full);
  assert.deepEqual(JSON.parse(routedRequest(request, 'read_only').input).filterCatalog, filterCatalog);
  assert.equal(compactRouterHoldout.flatMap(chat => chat.turns)
    .reduce((total, turn) => total + (turn.critical ? 3 : 1), 0), 15);
});

test('the blind fixture has enough trips for both page paths and a unique exact lookup', () => {
  const [first, second] = blindRouterHoldout;
  assert.deepEqual(first.initial, second.initial);
  assert.equal(countTrips(dataset, first.initial.filters), 33);
  assert.equal(countTrips(dataset, { ...first.initial.filters, bikeType: 'e-bike' }), 11);
  const lookup = blindRouterHoldout.at(-1).turns.at(-1).steps[0];
  const outcome = executePlan(catalog, dataset, initialDashboard, { outcome: 'actions', steps: [lookup] });
  assert.equal(outcome.state.selectedTripId, 555);
  assert.equal(blindRouterHoldout.flatMap(chat => chat.turns)
    .reduce((total, turn) => total + (turn.critical ? 3 : 1), 0), 17);
});

test('a same-value expected filter patch leaves the page where the actual executor would', () => {
  const state = { ...initialDashboard, filters: { station: 'market' }, page: 3 };
  const plan = { outcome: 'actions', steps: [
    { kind: 'patch', patch: { station: 'market' } }, { kind: 'page_offset', offset: 1 },
  ] };
  assert.equal(executePlan(catalog, dataset, state, plan).state.page, 4);
});
