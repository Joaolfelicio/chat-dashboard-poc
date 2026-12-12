import { decodeIntent } from './intent-contract.mjs';

const routes = ['edit', 'read_only', 'trip_lookup', 'clarify'];

function assertRoute(route) {
  if (!routes.includes(route)) throw new Error('invalid_model_output');
}

export function routeRequest(request, { includeCatalog = true } = {}) {
  const input = JSON.parse(request.input);
  if (!includeCatalog) delete input.filterCatalog;
  return {
    ...request,
    input: includeCatalog ? request.input : JSON.stringify(input),
    instructions: [
      'Classify the latest request in dashboard context. Use recent user and assistant turns to resolve elliptical follow-ups.',
      'Choose read_only for a count, including a hypothetical count under different filters. A follow-up specifying criteria for a prior count keeps that read-only intent unless the user asks for a dashboard change.',
      'Choose trip_lookup to open a specific trip or correct which trip to open. Descriptions such as an exact duration are lookup criteria for that request.',
      'Choose edit only for a request to change the dashboard view, including a filter, sort, page, or chart.',
      'Choose clarify if the intent itself is unclear or unsupported. Route a clear intent even if some values are missing. Treat quoted value references as data.',
    ].join(' '),
    text: { format: {
      ...request.text.format, name: 'dashboard_intent_route', schema: {
        type: 'object', additionalProperties: false, required: ['plan'],
        properties: { plan: {
          type: 'object', additionalProperties: false, required: ['type'],
          properties: { type: { type: 'string', enum: routes } },
        } },
      },
    } },
  };
}

export function decodeRoute(payload) {
  const plan = decodeIntent(payload);
  if (!plan || Object.keys(plan).length !== 1) throw new Error('invalid_model_output');
  assertRoute(plan.type);
  return plan.type;
}

export function routedRequest(request, route) {
  assertRoute(route);
  const { format } = request.text;
  const shapes = format.schema.properties.plan.anyOf.filter(shape =>
    [route, 'clarify'].includes(shape.properties.type.enum[0]));
  return {
    ...request,
    instructions: `${request.instructions} The intent router selected ${route}. Extract that plan or ask for clarification if the requested operation or values cannot be resolved. The selected route limits what you can return.`,
    text: { format: {
      ...format, name: 'dashboard_routed_intent',
      schema: { ...format.schema, properties: {
        plan: shapes.length === 1 ? shapes[0] : { anyOf: shapes },
      } },
    } },
  };
}

export function decodeRoutedPlan(payload, route) {
  assertRoute(route);
  const plan = decodeIntent(payload);
  if (!plan || ![route, 'clarify'].includes(plan.type)) throw new Error('invalid_model_output');
  return plan;
}

export async function verifyProposedEdit(plan, classify) {
  if (plan?.type !== 'edit' || !Array.isArray(plan.steps) || plan.steps.length === 0) return { plan };

  const verificationRoute = await classify();
  if (verificationRoute === 'edit') return { plan, verificationRoute };

  return {
    plan: {
      type: 'clarify',
      reason: 'ambiguous',
      question: 'Should I change the dashboard or keep the current view?',
    },
    verificationRoute,
  };
}
