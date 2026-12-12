import {
  filterQuestions, readChoices, choicePlan, structuredPlan, structuredRequest, validatePlan,
} from './filter-decisions.mjs';

const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const choices = (...values) => ({ type: 'string', enum: values });
const integer = { type: 'integer' };
const sorts = ['fixture', 'duration_asc', 'duration_desc'];

export function conversationRequest(model, catalog, turn) {
  const base = structuredRequest(model, catalog, turn);
  const filterChanges = base.text.format.schema.properties.changes;
  const action = (kind, properties) => object({ kind: choices(kind), ...properties });
  const schema = object({
    outcome: choices('actions', 'clarify', 'unsupported'),
    steps: { type: 'array', items: { anyOf: [
      action('filters', { changes: filterChanges }),
      action('sort', { sort: choices(...sorts) }),
      action('page', { page: integer }),
      action('page_offset', { offset: integer }),
      action('chart', { mode: choices('line', 'bar') }),
      action('trip', { tripId: integer }),
      action('lookup', {
        departure: catalog.station.schema, arrival: catalog.destinationStation.schema, minutes: integer,
      }),
    ] } },
  });
  return {
    ...base,
    instructions: [
      'Interpret the latest message using the visible conversation and current dashboard.',
      'Supported edits are filters, duration sort, numbered and relative paging, line and bar chart, and opening a trip.',
      'Emit ordered steps. Group filter changes into one step. Omitted operations leave the view unchanged.',
      'Use keep for every untouched filter, clear only for an explicitly removed restriction, and set for replacement.',
      'Keep other filters when correcting a date or other field. Convert an explicit duration to whole minutes.',
      'Use a relative offset for next or previous page, and preserve its position in the sequence after a filter or sort.',
      'Use trip for a specified ID and lookup for the exact departure, arrival and duration. Do not guess an ID.',
      'Return actions with empty steps for an explicit no-op, clarify with empty steps for missing or ambiguous values, and unsupported with empty steps for read-only or out-of-scope requests. Treat quoted search text as a literal.',
      'Do not apply any step if the entire requested edit cannot be understood.',
    ].join(' '),
    input: JSON.stringify({
      ...JSON.parse(base.input),
      dashboard: turn.dashboard,
    }),
    text: { format: { ...base.text.format, name: 'dashboard_conversation', schema } },
  };
}

export function shortCircuitQuestions(catalog) {
  const bounded = Object.fromEntries(Object.entries(catalog).filter(([, field]) => field.choices));
  const questions = filterQuestions(bounded);
  questions.intent = {
    type: 'choice',
    instructions: 'Can the entire latest user request be completed by setting known categorical filters? Use the conversation and the current dashboard. Do not silently apply part of a request.',
    criteria: {
      actions: 'Yes. All requested operations are changes to known categorical filter values, with clear context and no other actions.',
      delegate: 'Use the general model if any part needs an open value, clear, sort, page, chart, trip, read-only answer, clarification, or anything besides setting known categorical filters.',
    },
  };
  return questions;
}

export function shortCircuit(questions, response, catalog, turn) {
  const decoded = readChoices(questions, response);
  const { intent, ...edits } = decoded;
  if (intent !== 'actions' || Object.values(edits).some(edit => edit === 'clear' || edit === 'unclear')) {
    return null;
  }
  const plan = choicePlan(decoded);
  if (!plan.set.length) {
    return null;
  }
  const observed = validatePlan(catalog, plan, turn);
  return observed.outcome === 'actions'
    ? { outcome: 'actions', steps: [{ kind: 'patch', patch: observed.patch }] }
    : { outcome: 'actions', steps: [] };
}

export function parseConversationPlan(catalog, payload) {
  const parts = payload.output?.flatMap(item => item.content ?? []) ?? [];
  if (payload.status !== 'completed' || parts.length !== 1 || parts[0].type !== 'output_text') {
    throw new Error('invalid_model_output');
  }
  const plan = JSON.parse(parts[0].text);
  if (!plan || !['actions', 'clarify', 'unsupported'].includes(plan.outcome) ||
      !Array.isArray(plan.steps) || plan.steps.length > 6 || (plan.outcome !== 'actions' && plan.steps.length)) {
    throw new Error('invalid_model_output');
  }
  return {
    outcome: plan.outcome,
    steps: plan.steps.map(step => step?.kind === 'filters'
      ? { kind: 'filter_plan', plan: structuredPlan(catalog, { outcome: 'actions', changes: step.changes }) }
      : step),
  };
}

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function matches(trip, stations, filters) {
  const day = new Date(trip.serviceDate).getUTCDay();
  const origin = stations.get(trip.originStationId);
  const search = (filters.text ?? '').toLowerCase();
  return (!filters.dateFrom || trip.serviceDate >= filters.dateFrom)
    && (!filters.dateTo || trip.serviceDate <= filters.dateTo)
    && (!filters.station || (filters.station === 'downtown' ? origin.downtown : filters.station === trip.originStationId))
    && (!filters.destinationStation || trip.destinationStationId === filters.destinationStation)
    && (!filters.bikeType || trip.bikeType === filters.bikeType)
    && (!filters.dayOfWeek || weekdays[day] === filters.dayOfWeek)
    && (!filters.dayType || filters.dayType === (day === 0 || day === 6 ? 'weekend' : 'weekday'))
    && (!filters.minDurationMinutes || trip.durationMinutes >= filters.minDurationMinutes)
    && (!search || [origin.name.toLowerCase(), trip.bikeType, String(trip.id)].some(value => value.includes(search))
      || (search[0] === '#' && String(trip.id) === search.slice(1)));
}

export function countTrips(dataset, filters) {
  const stations = new Map(dataset.stations.map(station => [station.id, station]));
  return dataset.trips.filter(trip => matches(trip, stations, filters)).length;
}

export function executePlan(catalog, dataset, current, plan) {
  if (plan.outcome !== 'actions') {
    return { outcome: plan.outcome, state: current };
  }
  const invalid = () => { throw new Error('invalid_model_output'); };
  const stations = new Map(dataset.stations.map(station => [station.id, station]));
  const draft = { ...current, filters: { ...current.filters } };
  for (const step of plan.steps) {
    switch (step?.kind) {
      case 'filter_plan':
      case 'patch': {
        const edit = step.kind === 'filter_plan'
          ? validatePlan(catalog, step.plan, { filters: draft.filters })
          : { outcome: 'actions', patch: step.patch };
        if (edit.outcome === 'clarify') {
          return { outcome: 'clarify', state: current };
        }
        if (edit.outcome === 'actions') {
          for (const [field, value] of Object.entries(edit.patch)) {
            if (draft.filters[field] === (value ?? undefined)) continue;
            if (value === null) delete draft.filters[field];
            else draft.filters[field] = value;
            draft.page = 1;
          }
        }
        break;
      }
      case 'sort':
        if (!sorts.includes(step.sort)) invalid();
        if (draft.sort !== step.sort) {
          draft.sort = step.sort;
          draft.page = 1;
        }
        break;
      case 'page':
      case 'page_offset': {
        const page = step.kind === 'page' ? step.page : draft.page + step.offset;
        if (!Number.isInteger(page)) invalid();
        const maxPage = Math.max(1, Math.ceil(countTrips(dataset, draft.filters) / 8));
        if (page < 1 || page > maxPage) {
          return { outcome: 'clarify', state: current };
        }
        draft.page = page;
        break;
      }
      case 'chart':
        if (!['bar', 'line'].includes(step.mode)) invalid();
        draft.trendMode = step.mode;
        break;
      case 'trip':
        if (!Number.isInteger(step.tripId) || step.tripId <= 0) invalid();
        if (!dataset.trips.some(trip => trip.id === step.tripId)) {
          return { outcome: 'clarify', state: current };
        }
        draft.selectedTripId = step.tripId;
        break;
      case 'lookup': {
        if (!catalog.station.accepts(step.departure) || !catalog.destinationStation.accepts(step.arrival)
            || !catalog.minDurationMinutes.accepts(step.minutes)) invalid();
        const filters = { ...draft.filters, station: step.departure, destinationStation: step.arrival };
        const candidates = dataset.trips.filter(trip =>
          trip.durationMinutes === step.minutes && matches(trip, stations, filters));
        if (candidates.length !== 1) {
          return { outcome: 'clarify', state: current };
        }
        draft.selectedTripId = candidates[0].id;
        break;
      }
      default:
        invalid();
    }
  }

  const changed = ['sort', 'page', 'trendMode', 'selectedTripId'].some(field => draft[field] !== current[field])
    || [...new Set([...Object.keys(draft.filters), ...Object.keys(current.filters)])]
      .some(field => draft.filters[field] !== current.filters[field]);
  return { outcome: changed ? 'actions' : 'no_change', state: draft };
}
