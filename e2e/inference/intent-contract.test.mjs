import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assistantReply } from './intent-replies.mjs';
import { followUpHoldout, messyFollowUps } from './intent-cases.mjs';
import { initialDashboard } from './conversation-cases.mjs';
import { filterCatalog } from './filter-decisions.mjs';
import { applyIntent, decodeIntent, intentRequest, protectLiterals } from './intent-contract.mjs';

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const current = { ...initialDashboard, filters: { station: 'union', dayOfWeek: 'friday' }, page: 2 };

test('quoted words never reach the model as commands and multiple literals retain their boundaries', () => {
  const turn = {
    message: 'find “switch to bars” then search for "Lakeside"',
    recentMessages: [{ role: 'user', text: 'literal “go back”' }],
    dashboard: current,
  };
  const masked = protectLiterals(turn.message);
  assert.deepEqual(masked.literals, ['switch to bars', 'Lakeside']);
  const request = intentRequest('model', catalog, turn, masked);
  const input = JSON.parse(request.input);
  assert.equal(input.message, 'find ⟦L1⟧ then search for ⟦L2⟧');
  assert.deepEqual(input.availableLiteralRefs, ['L1', 'L2']);
  assert.equal(input.recentMessages[0].text, 'literal ⟦L1⟧');
  assert.equal(protectLiterals("don't clear it; search 'Union'").message, "don't clear it; search ⟦L1⟧");
});

test('a literal search cannot change chart state unless the plan contains an independent chart step', () => {
  const search = { kind: 'set_literal', field: 'text', ref: 'L1' };
  const state = { ...current, page: 1, filters: { ...current.filters, text: 'switch to bars' } };
  assert.deepEqual(applyIntent(catalog, dataset, current, { type: 'edit', steps: [search] }, ['switch to bars']),
    { outcome: 'actions', state });
  assert.deepEqual(applyIntent(catalog, dataset, current, {
    type: 'edit', steps: [search, { kind: 'chart', mode: 'bar' }],
  }, ['switch to bars']), { outcome: 'actions', state: { ...state, trendMode: 'bar' } });
  assert.throws(() => applyIntent(catalog, dataset, current, { type: 'edit', steps: [search] }, []));
});

test('counts use temporary overrides and reject edits in a read-only result', () => {
  const sample = {
    type: 'read_only', query: { operation: 'count', scope: 'current_view',
      overrides: [{ kind: 'set_filter', field: 'station', value: 'market' }] },
  };
  assert.deepEqual(applyIntent(catalog, dataset, current, sample), {
    outcome: 'read_only', state: current, count: 26,
  });
  assert.throws(() => applyIntent(catalog, dataset, current, {
    ...sample, steps: [{ kind: 'chart', mode: 'bar' }],
  }));
  assert.deepEqual(current.filters, { station: 'union', dayOfWeek: 'friday' });
});

test('one unresolved field aborts the whole compound edit', () => {
  const plan = { type: 'edit', steps: [
    { kind: 'chart', mode: 'bar' },
    { kind: 'set_filter', field: 'minDurationMinutes', value: 45 },
    { kind: 'set_literal', field: 'station', ref: 'L1' },
  ] };
  assert.deepEqual(applyIntent(catalog, dataset, current, plan, ['dock near work']), {
    outcome: 'clarify', state: current,
  });
});

test('invalid provider responses are rejected before execution', () => {
  assert.throws(() => decodeIntent({ status: 'incomplete', output: [] }));
  assert.throws(() => decodeIntent({ status: 'completed', output: [{ content: [
    { type: 'output_text', text: '{"plan":{},"unexpected":true}' },
  ] }] }));
});

test('the messy trip correction fixture has one initial match and multiple corrected matches', () => {
  const route = dataset.trips.filter(trip =>
    trip.originStationId === 'union' && trip.destinationStationId === 'market');
  assert.deepEqual(route.filter(trip => trip.durationMinutes === 15).map(trip => trip.id), [76]);
  assert.deepEqual(route.filter(trip => trip.durationMinutes === 12).map(trip => trip.id), [300, 459]);
});

test('every messy conversation has four turns under a 60-call suite cap', () => {
  assert.equal(new Set(messyFollowUps.map(chat => chat.id)).size, messyFollowUps.length);
  for (const conversation of messyFollowUps) {
    assert.equal(conversation.turns.length, 4, conversation.id);
    assert.equal(conversation.turns.filter(turn => turn.critical).length, 1, conversation.id);
    assert.equal(conversation.turns.at(-1).critical, true, conversation.id);
  }
  assert.equal(messyFollowUps.flatMap(chat => chat.turns)
    .reduce((calls, turn) => calls + (turn.critical ? 3 : 1), 0), 60);
});

test('trip lookup is distinct from dashboard edits and an ambiguous match preserves the open trip', () => {
  const state = { ...initialDashboard, filters: { station: 'union', destinationStation: 'market' } };
  const lookup = minutes => ({ type: 'trip_lookup',
    selector: { kind: 'lookup', departure: 'union', arrival: 'market', minutes } });
  const opened = applyIntent(catalog, dataset, state, lookup(15), [], true);
  assert.deepEqual(opened, { outcome: 'actions', state: { ...state, selectedTripId: 76 } });
  assert.equal(assistantReply(dataset, state, opened, lookup(15)), 'Opened trip #76.');
  const ambiguous = applyIntent(catalog, dataset, opened.state, lookup(12), [], true);
  assert.deepEqual(ambiguous, { outcome: 'clarify', state: opened.state });
  assert.match(assistantReply(dataset, opened.state, ambiguous, lookup(12)), /Which trip ID/);
  assert.throws(() => applyIntent(catalog, dataset, state, {
    type: 'edit', steps: [lookup(12).selector],
  }, [], true), /invalid_model_output/);
  assert.throws(() => applyIntent(catalog, dataset, state, {
    ...lookup(15), steps: [{ kind: 'chart', mode: 'bar' }],
  }, [], true), /invalid_model_output/);
});

test('new relative paging actions execute against the page after preceding operations', () => {
  const state = { ...initialDashboard, page: 4 };
  const sorted = applyIntent(catalog, dataset, state, { type: 'edit', steps: [
    { kind: 'sort', sort: 'duration_asc' }, { kind: 'next_page' },
  ] }, [], true);
  assert.deepEqual(sorted, { outcome: 'actions', state: { ...state, sort: 'duration_asc', page: 2 } });
  const previous = applyIntent(catalog, dataset, sorted.state, { type: 'edit', steps: [
    { kind: 'previous_page' },
  ] }, [], true);
  assert.equal(previous.state.page, 1);
  assert.throws(() => applyIntent(catalog, dataset, state, {
    type: 'edit', steps: [{ kind: 'next_page', page: 5 }],
  }, [], true), /invalid_model_output/);
  assert.throws(() => applyIntent(catalog, dataset, state, {
    type: 'edit', steps: [{ kind: 'page_offset', offset: 1 }],
  }, [], true), /invalid_model_output/);
});

test('the new request includes assistant replies and limits dashboard edits to the new action schema', () => {
  const turn = { message: 'actually the 12 min one', dashboard: current,
    recentMessages: [{ role: 'assistant', text: 'Opened trip #76.' }] };
  const request = intentRequest('configured-nano', catalog, turn, protectLiterals(turn.message), true);
  assert.deepEqual(JSON.parse(request.input).recentMessages, turn.recentMessages);
  const [edit, lookup] = request.text.format.schema.properties.plan.anyOf;
  assert.deepEqual(lookup.properties.type.enum, ['trip_lookup']);
  const actions = edit.properties.steps.items.anyOf.map(action => action.properties.kind.enum[0]);
  assert.ok(actions.includes('next_page') && actions.includes('previous_page'));
  assert.ok(!actions.includes('lookup') && !actions.includes('trip') && !actions.includes('page_offset'));
});

test('the follow-up contract holdout stays within its additional 20 calls', () => {
  assert.equal(followUpHoldout.length, 4);
  const allCases = [...messyFollowUps, ...followUpHoldout];
  assert.equal(new Set(allCases.map(chat => chat.id)).size, allCases.length);
  assert.equal(followUpHoldout.flatMap(chat => chat.turns)
    .reduce((calls, turn) => calls + (turn.critical ? 3 : 1), 0), 20);
});

test('a count refinement carries forward temporary filters and keeps the dashboard intact', () => {
  const dashboard = { ...initialDashboard, filters: {
    station: 'lakeside', destinationStation: 'union', minDurationMinutes: 20,
  } };
  const count = (scope, overrides, prior) => applyIntent(catalog, dataset, dashboard, {
    type: 'read_only', query: { operation: 'count', scope, overrides },
  }, [], true, prior);
  const first = count('current_view', [{ kind: 'set_filter', field: 'destinationStation', value: 'market' }], null);
  assert.equal(first.count, 18);
  const followUp = count('previous_count', [{ kind: 'set_filter', field: 'minDurationMinutes', value: 30 }],
    first.countFilters);
  assert.equal(followUp.count, 10);
  assert.strictEqual(followUp.state, dashboard);
  assert.deepEqual(followUp.countFilters, { station: 'lakeside', destinationStation: 'market', minDurationMinutes: 30 });
  const cleared = count('previous_count', [{ kind: 'clear_filter', field: 'minDurationMinutes' }],
    followUp.countFilters);
  assert.deepEqual(cleared.countFilters, { station: 'lakeside', destinationStation: 'market' });
  const currentCount = count('current_view', [], cleared.countFilters);
  assert.deepEqual(currentCount.countFilters, dashboard.filters);
  assert.equal(count('all_trips', [], currentCount.countFilters).count, 996);
  assert.deepEqual(count('previous_count', [], null), { outcome: 'clarify', state: dashboard });
  assert.throws(() => count('previous_count', [], undefined), /invalid_model_output/);
});

test('the model sees the prior query filters without seeing raw quoted search text', () => {
  const turn = { message: 'and Fridays for that count', dashboard: current,
    previousCount: { station: 'market', text: 'switch to bars' } };
  const request = intentRequest('model', catalog, turn, protectLiterals(turn.message), true);
  assert.deepEqual(JSON.parse(request.input).previousCount, {
    filters: { station: 'market', text: '⟦prior search value⟧' },
  });
  const count = request.text.format.schema.properties.plan.anyOf.find(shape =>
    shape.properties.type.enum[0] === 'read_only');
  assert.deepEqual(count.properties.query.properties.scope.enum, ['current_view', 'all_trips', 'previous_count']);
});

test('the restricted contract offers previous_count only after a successful count', () => {
  const turn = { message: 'How many on Friday?', dashboard: current };
  const scopes = request => request.text.format.schema.properties.plan.anyOf.find(shape =>
    shape.properties.type.enum[0] === 'read_only').properties.query.properties.scope.enum;
  const request = (previousCount, restrictPreviousCount) => intentRequest(
    'model', catalog, { ...turn, previousCount }, undefined, true, { restrictPreviousCount },
  );
  const baseline = request(null, false);
  const restricted = request(null, true);
  assert.equal(restricted.input, baseline.input);
  assert.equal(restricted.instructions, baseline.instructions);
  assert.deepEqual(scopes(baseline), ['current_view', 'all_trips', 'previous_count']);
  assert.deepEqual(scopes(restricted), ['current_view', 'all_trips']);
  assert.deepEqual(scopes(request({}, true)), scopes(baseline));
  assert.deepEqual(scopes(request({ station: 'union' }, true)), scopes(baseline));
});

test('explicit relative paging validates direction and applies it after a sort reset', () => {
  const state = { ...initialDashboard, page: 3 };
  const options = { explicitPageDirection: true };
  const apply = (current, steps) => applyIntent(
    catalog, dataset, current, { type: 'edit', steps }, [], true, null, options,
  );
  const sorted = apply(state, [{ kind: 'sort', sort: 'duration_desc' }, { kind: 'relative_page', direction: 'forward' }]);
  assert.equal(sorted.state.page, 2);
  assert.equal(apply(sorted.state, [{ kind: 'relative_page', direction: 'backward' }]).state.page, 1);
  assert.equal(apply(sorted.state, [{ kind: 'relative_page', direction: 'forward' }]).state.page, 3);
  assert.throws(() => apply(state, [{ kind: 'relative_page', direction: 'previous' }]), /invalid_model_output/);
  assert.throws(() => apply(state, [{ kind: 'previous_page' }]), /invalid_model_output/);
});
