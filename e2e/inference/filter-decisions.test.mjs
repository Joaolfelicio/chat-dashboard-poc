import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import test from 'node:test';
import {
  applyInterpretation, decisionRequest, filterCatalog, filterQuestions,
  interpretChoices, structuredPlan, structuredRequest, validatePlan,
} from './filter-decisions.mjs';

const catalog = filterCatalog([{ id: 'union', name: 'Union' }], true);
const current = {
  message: 'these ones', filters: { station: 'union', dayOfWeek: 'tuesday', dateTo: '2026-06-10' }, page: 3,
  expected: { forbidden: 'The request must not leak the expected answer.' },
};
const plan = { outcome: 'actions', set: [{ field: 'bikeType', value: 'e-bike' }], clear: ['dayOfWeek'] };

test('a validated patch changes only explicit filters and resets pagination', () => {
  const result = validatePlan(catalog, plan, current);
  deepStrictEqual(result, { outcome: 'actions', patch: { bikeType: 'e-bike', dayOfWeek: null } });
  deepStrictEqual(applyInterpretation(current, result), {
    filters: { station: 'union', dateTo: '2026-06-10', bikeType: 'e-bike' }, page: 1,
  });
});

test('malformed patches are rejected atomically', () => {
  for (const invalid of [
    { ...plan, clear: ['bikeType'] },
    { ...plan, clear: ['typo'] },
    { ...plan, set: [{ field: 'bikeType', value: 'unknown' }] },
    { ...plan, set: [{ field: 'dateFrom', value: '2026-02-30' }] },
    { ...plan, outcome: 'unsupported' },
  ]) throws(() => validatePlan(catalog, invalid, current));
});

test('inverted date and unchanged filters preserve the whole view', () => {
  for (const [edit, outcome] of [
    [{ field: 'dateFrom', value: '2026-06-20' }, 'clarify'],
    [{ field: 'station', value: 'union' }, 'no_change'],
  ]) {
    const result = validatePlan(catalog, { outcome: 'actions', set: [edit], clear: [] }, current);
    equal(result.outcome, outcome);
    deepStrictEqual(applyInterpretation(current, result), { filters: current.filters, page: 3 });
  }
});

test('requests include the catalog and context without a proposal or expected answer', () => {
  const basicCatalog = filterCatalog([{ id: 'union', name: 'Union' }]);
  const questions = filterQuestions(basicCatalog);
  equal(Object.keys(questions).length, 5);
  equal(questions.station.criteria.union, 'Union');
  for (const body of [decisionRequest('model', questions, current), structuredRequest('model', catalog, current)]) {
    const request = JSON.stringify(body);
    equal(request.includes('must not leak'), false);
    equal(request.includes('these ones'), true);
    equal(request.includes('Union'), true);
  }
  const answers = Object.fromEntries(Object.keys(questions).map(key => [
    key, { type: 'choice', choice: key === 'intent' ? 'actions' : key === 'station' ? 'unclear' : 'keep' },
  ]));
  deepStrictEqual(interpretChoices(questions, { answers }), { outcome: 'clarify', set: [], clear: [] });
});


test('a declared numeric field adds a schema alternative and works in the same validator', () => {
  const extended = {
    ...catalog,
    minBatteryPercent: {
      description: 'Minimum battery percentage',
      schema: { type: 'integer' },
      accepts: value => Number.isInteger(value) && value >= 0 && value <= 100,
    },
  };
  const request = structuredRequest('model', extended, current);
  const change = request.text.format.schema.properties.changes.properties.minBatteryPercent;
  equal(change.anyOf.find(edit => edit.properties.operation.enum.includes('set')).properties.value.type, 'integer');
  const plan = { outcome: 'actions', set: [{ field: 'minBatteryPercent', value: 35 }], clear: [] };
  deepStrictEqual(validatePlan(extended, plan, current), {
    outcome: 'actions', patch: { minBatteryPercent: 35 },
  });
  throws(() => validatePlan(catalog, plan, current));
});

test('the structured schema gives each field one edit and rejects set plus clear shapes', () => {
  const basicCatalog = filterCatalog([{ id: 'union', name: 'Union' }]);
  const changes = Object.fromEntries(Object.keys(basicCatalog).map(field => [field, { operation: 'keep' }]));
  changes.bikeType = { operation: 'set', value: 'classic' };
  const plan = structuredPlan(basicCatalog, { outcome: 'actions', changes });
  deepStrictEqual(validatePlan(basicCatalog, plan, current), { outcome: 'actions', patch: { bikeType: 'classic' } });
  throws(() => structuredPlan(basicCatalog, {
    outcome: 'actions', changes: { ...changes, bikeType: { operation: 'clear', value: 'classic' } },
  }));
});
