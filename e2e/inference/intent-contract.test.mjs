import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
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
