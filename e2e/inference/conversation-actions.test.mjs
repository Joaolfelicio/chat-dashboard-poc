import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { filterCatalog } from './filter-decisions.mjs';
import { conversations, initialDashboard } from './conversation-cases.mjs';
import { conversationRequest, executePlan, shortCircuit, shortCircuitQuestions } from './conversation-actions.mjs';

const dataset = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const catalog = filterCatalog(dataset.stations, true);
const apply = (state, steps) => executePlan(catalog, dataset, state, { outcome: 'actions', steps });
const questions = shortCircuitQuestions(catalog);

test('sort resets the page before the next-page step', () => {
  const result = apply({ ...initialDashboard, page: 4, filters: { station: 'market' } }, [
    { kind: 'sort', sort: 'duration_asc' }, { kind: 'page_offset', offset: 1 },
  ]);
  assert.deepEqual(result.state, {
    ...initialDashboard, page: 2, sort: 'duration_asc', filters: { station: 'market' },
  });
});

test('ambiguous trip lookups and invalid pages leave the entire view alone', () => {
  const state = { ...initialDashboard, filters: { station: 'market', destinationStation: 'union' } };
  const lookup = { kind: 'lookup', departure: 'market', arrival: 'union', minutes: 19 };
  assert.equal(apply(state, [lookup]).state.selectedTripId, 729);
  for (const invalid of [{ ...lookup, minutes: 7 }, { kind: 'page', page: 999 }]) {
    assert.deepEqual(apply(state, [{ kind: 'chart', mode: 'bar' }, invalid]), { outcome: 'clarify', state });
  }
});

test('short circuit allows typed set choices and delegates clears or empty guesses', () => {
  const response = edits => ({ answers: Object.fromEntries(Object.keys(questions).map(key =>
    [key, { type: 'choice', choice: key === 'intent' ? 'actions' : edits[key] ?? 'keep' }])) });
  const turn = { filters: { station: 'market' } };
  assert.deepEqual(shortCircuit(questions, response({ bikeType: 'e-bike' }), catalog, turn).steps,
    [{ kind: 'patch', patch: { bikeType: 'e-bike' } }]);
  for (const edits of [{}, { station: 'clear' }, { station: 'unclear' }]) {
    assert.equal(shortCircuit(questions, response(edits), catalog, turn), null);
  }
});

test('conversation schema receives real state and history without the gold label', () => {
  const recentMessages = [{ role: 'user', text: 'June rides' }];
  const dashboard = { ...initialDashboard, page: 3 };
  const request = conversationRequest('gpt', catalog, {
    message: 'make that May', recentMessages, dashboard, expected: 'secret label',
  });
  const input = JSON.parse(request.input);
  assert.deepEqual(input.recentMessages, recentMessages);
  assert.deepEqual(input.dashboard, dashboard);
  assert.equal(Object.hasOwn(input, 'expected'), false);
  assert.equal(request.text.format.schema.properties.steps.items.anyOf.length, 7);
});

test('gold conversations have valid labelled transitions and at least three turns', () => {
  for (const conversation of conversations) {
    assert.ok(conversation.turns.length === 3 || conversation.turns.length === 4);
    let state = { ...initialDashboard, ...conversation.initial };
    for (const entry of conversation.turns) {
      const observed = executePlan(catalog, dataset, state, {
        outcome: entry.outcome ?? 'actions', steps: entry.steps ?? [],
      });
      assert.equal(observed.outcome, entry.outcome ?? (entry.steps.length ? 'actions' : 'no_change'), entry.text);
      state = observed.state;
    }
  }
});
