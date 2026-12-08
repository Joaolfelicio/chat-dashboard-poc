import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildCoverageCases, stratifiedCases } from './coverage-cases.mjs';
import { applyInterpretation, filterCatalog, structuredPlan, validatePlan } from './filter-decisions.mjs';

const { stations } = JSON.parse(await readFile(new URL('../../fixtures/bike-share-v1.json', import.meta.url)));
const common = buildCoverageCases(stations, false);
const all = buildCoverageCases(stations, true);
const commonIds = new Set(common.map(entry => entry.id));
const extra = all.filter(entry => !commonIds.has(entry.id));
const catalog = filterCatalog(stations, true);

test('coverage matrix uses unique IDs, inputs, and stable balanced samples', () => {
  equal(common.length, 180);
  equal(all.length, 252);
  equal(new Set(all.map(entry => entry.id)).size, all.length);
  equal(new Set(all.map(entry => JSON.stringify([entry.message, entry.filters, entry.recentMessages]))).size, all.length);
  for (const [source, limit] of [[common, 96], [extra, 32]]) {
    const sample = stratifiedCases(source, limit);
    equal(sample.length, limit);
    equal(new Set(sample.map(entry => entry.id)).size, limit);
    deepStrictEqual(new Set(sample.map(entry => entry.group)), new Set(source.map(entry => entry.group)));
    deepStrictEqual(sample, stratifiedCases(source, limit));
  }
});

for (const entry of all) {
  test(`preserve unrelated dashboard state for ${entry.id}`, () => {
    const changes = Object.fromEntries(Object.keys(catalog).map(field => [field, { operation: 'keep' }]));
    const expectedFilters = { ...entry.filters };
    for (const [field, value] of Object.entries(entry.expected.patch ?? {})) {
      ok(Object.hasOwn(catalog, field));
      if (value === null) {
        changes[field] = { operation: 'clear' };
        delete expectedFilters[field];
      } else {
        changes[field] = { operation: 'set', value };
        expectedFilters[field] = value;
      }
    }

    // The input here is the labelled plan, provided by the test and never by a live runner.
    const outcome = entry.expected.outcome === 'no_change' ? 'actions' : entry.expected.outcome;
    const accepted = validatePlan(catalog, structuredPlan(catalog, { outcome, changes }), entry);
    deepStrictEqual(accepted, entry.expected);
    deepStrictEqual(applyInterpretation(entry, accepted), {
      filters: expectedFilters, page: entry.expected.outcome === 'actions' ? 1 : entry.page,
    });
  });
}
