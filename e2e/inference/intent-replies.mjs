import { countTrips } from './conversation-actions.mjs';

export function assistantReply(dataset, incoming, observed, plan) {
  const { outcome, state } = observed;
  if (outcome === 'read_only') return `${observed.count} matching trips.`;
  if (outcome === 'unsupported') return 'I can help with supported requests about this dashboard.';
  if (outcome === 'clarify') {
    if (plan.type === 'clarify') return plan.question.trim().slice(0, 400) || 'Which change should I make?';
    if (plan.type === 'trip_lookup') return 'I could not open a unique trip. Which trip ID should I open?';
    return 'Which dashboard change and exact values should I use?';
  }
  if (plan.type === 'trip_lookup') return `Opened trip #${state.selectedTripId}.`;
  if (outcome === 'no_change') return 'The dashboard already matches that request.';

  const changes = [];
  const filterFields = new Set([...Object.keys(incoming.filters), ...Object.keys(state.filters)]);
  if ([...filterFields].some(field => incoming.filters[field] !== state.filters[field])) {
    changes.push(`Updated filters. ${countTrips(dataset, state.filters)} matching trips.`);
  }
  if (state.sort !== incoming.sort) changes.push('Updated the sort order.');
  if (state.page !== incoming.page) changes.push(`Showing page ${state.page}.`);
  if (state.trendMode !== incoming.trendMode) {
    changes.push(state.trendMode === 'bar' ? 'Switched to bars.' : 'Switched to a line chart.');
  }
  return changes.join(' ') || 'Updated the dashboard.';
}
