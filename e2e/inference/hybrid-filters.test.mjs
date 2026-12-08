import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCatalog } from './filter-decisions.mjs';
import { hybridCases } from './hybrid-cases.mjs';
import { resolveRoute, routeWithDecision, routingQuestions } from './hybrid-filters.mjs';

const catalog = filterCatalog([{ id: 'market', name: 'Market' }, { id: 'union', name: 'Union' }], true);
const questions = routingQuestions(catalog);
const input = { message: 'the phrase only the user said', filters: { station: 'union' }, expected: 'test answer' };
const fakeDecision = (intent, fields = {}) => async build => {
  const request = build('decision');
  assert.equal(request.state.message, input.message);
  assert.equal(Object.hasOwn(request.state, 'expected'), false);
  const answers = Object.fromEntries(Object.keys(request.questions).map(name =>
    [name, { type: 'choice', choice: name === 'intent' ? intent : fields[name] ?? 'keep' }]));
  return { payload: { answers }, usage: { estimatedUsd: 0.01 } };
};

test('the router generates questions for all categorical fields and labels open values', () => {
  assert.ok(questions.dayType);
  assert.equal(questions.minDurationMinutes, undefined);
  assert.ok(questions.intent.instructions.includes('Minimum trip duration'));
});

test('bounded edits complete with one call and preserve omitted fields', async () => {
  const routed = await routeWithDecision(catalog, questions, input, fakeDecision('actions', { bikeType: 'e-bike' }));
  assert.equal(routed.route, 'bounded');
  const result = await resolveRoute(catalog, input, routed, () => assert.fail('unexpected handoff'));
  assert.deepEqual(result.observed, { outcome: 'actions', patch: { bikeType: 'e-bike' } });
});

test('handoff sends original context and commits only the structured result', async () => {
  const routed = await routeWithDecision(catalog, questions, input, fakeDecision('extract', { station: 'market' }));
  assert.equal(routed.route, 'handoff');
  assert.deepEqual(routed.decisionOnly, { outcome: 'unsupported' });
  const result = await resolveRoute(catalog, input, routed, async build => {
    const request = build('structured');
    const state = JSON.parse(request.input);
    assert.equal(state.message, input.message);
    assert.deepEqual(state.dashboard.filters, input.filters);
    assert.equal(Object.hasOwn(state, 'expected'), false);
    const changes = Object.fromEntries(Object.keys(catalog).map(name => [name, { operation: 'keep' }]));
    changes.minDurationMinutes = { operation: 'set', value: 90 };
    return { payload: { status: 'completed', output: [{ content: [
      { type: 'output_text', text: JSON.stringify({ outcome: 'actions', changes }) },
    ] }] } };
  });
  assert.deepEqual(result.observed, { outcome: 'actions', patch: { minDurationMinutes: 90 } });
});

test('read-only and ambiguous routes make no edits and do not hand off', async () => {
  for (const intent of ['clarify', 'unsupported']) {
    const routed = await routeWithDecision(catalog, questions, input, fakeDecision(intent, { station: 'market' }));
    const result = await resolveRoute(catalog, input, routed, () => assert.fail('unexpected handoff'));
    assert.deepEqual(result.observed, { outcome: intent });
  }
  await assert.rejects(routeWithDecision(catalog, questions, input, fakeDecision('invented')), /invalid_model_output/);
});

test('the frozen comparison covers mixed edits, no-ops, ambiguity, and read-only routes', () => {
  const cases = hybridCases();
  assert.equal(cases.length, 39);
  assert.equal(new Set(cases.map(entry => entry.id)).size, cases.length);
  assert.deepEqual(new Set(cases.map(entry => entry.route)), new Set(['bounded', 'handoff', 'clarify', 'unsupported']));
  assert.equal(cases.filter(entry => entry.expected.outcome === 'no_change').length, 3);
  assert.ok(cases.some(entry => entry.route === 'handoff' && Object.keys(entry.expected.patch).length > 1));
});
