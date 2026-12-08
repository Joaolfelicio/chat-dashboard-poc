import {
  choicePlan, decisionRequest, filterQuestions, readChoices, structuredPlan, structuredRequest, validatePlan,
} from './filter-decisions.mjs';

export function routingQuestions(catalog) {
  const bounded = Object.fromEntries(Object.entries(catalog).filter(([, field]) => field.choices));
  const open = Object.entries(catalog).filter(([, field]) => !field.choices).map(([, field]) => field.description);
  const questions = filterQuestions(bounded);
  return {
    ...questions,
    intent: {
      type: 'choice',
      instructions: [
        'Choose the route for the complete latest request. Use dashboard state and chat context.',
        'An information question is read-only even if it mentions filters. Preserve scope from earlier messages.',
        'Only the mentioned filters should change. A request like “only Monday” applies to the day filter.',
        `Supported open-value filters are: ${open.join(', ')}.`,
      ].join(' '),
      criteria: {
        actions: 'The complete edit can be resolved by selecting known values for categorical filters, including clearing them or keeping an already selected value.',
        extract: 'The requested edit includes a date bound, duration, or literal search value, or asks to clear one of those fields. Use this for a request that mixes categorical and open-value changes.',
        clarify: 'A requested edit cannot be uniquely resolved from user words and context, including alternatives for a single field and unknown references.',
        unsupported: 'The main request is read-only, unrelated, or asks for an operation outside the dashboard filter catalog.',
      },
    },
  };
}

export async function fromStructured(catalog, current, call) {
  const { payload, usage } = await call(model => structuredRequest(model, catalog, current));
  const parts = payload.output?.flatMap(item => item.content ?? []) ?? [];
  if (payload.status !== 'completed' || parts.length !== 1 || parts[0].type !== 'output_text') {
    throw new Error('invalid_model_output');
  }
  const plan = structuredPlan(catalog, JSON.parse(parts[0].text));
  return { observed: validatePlan(catalog, plan, current), usage };
}

export async function routeWithDecision(catalog, questions, current, call) {
  const { payload, usage } = await call(model => decisionRequest(model, questions, current));
  const choices = readChoices(questions, payload);
  if (choices.intent === 'extract') {
    return { route: 'handoff', decisionOnly: { outcome: 'unsupported' }, usage };
  }

  const plan = choicePlan(choices);
  const observed = validatePlan(catalog, plan, current);
  return { route: plan.outcome === 'actions' ? 'bounded' : plan.outcome, decisionOnly: observed, usage };
}

export async function resolveRoute(catalog, current, routed, call) {
  if (routed.route === 'handoff') {
    return fromStructured(catalog, current, call);
  }
  return { observed: routed.decisionOnly };
}
