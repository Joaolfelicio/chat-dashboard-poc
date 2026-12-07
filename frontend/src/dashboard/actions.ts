import type { DashboardAction, DashboardQuery, FilterSet } from '../api/contracts';
import type { DashboardView } from '../chat/session';

export function normalizeFilters(filters: FilterSet): FilterSet {
  const result = { ...filters, text: filters.text?.trim() };
  return Object.fromEntries(Object.entries(result).filter(([, value]) =>
    value !== undefined && value !== null && value !== ''));
}

export function hasSameDashboardFilters(first: DashboardQuery, second: DashboardQuery) {
  const left = normalizeFilters(first.filters);
  const right = normalizeFilters(second.filters);
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]) as Set<keyof FilterSet>;
  return first.templateId === second.templateId
    && [...keys].every((key) => left[key] === right[key]);
}

export function isSameQuery(first: DashboardQuery, second: DashboardQuery) {
  return first.sort === second.sort && first.page === second.page && hasSameDashboardFilters(first, second);
}

export function reduceActions(view: DashboardView, actions: DashboardAction[]): DashboardView {
  let next = view;
  for (const action of actions) {
    switch (action.kind) {
      case 'set_filters':
        next = { ...next, query: { ...next.query, filters: normalizeFilters({ ...next.query.filters, ...action.patch }), page: 1 } };
        break;
      case 'clear_filters':
        next = { ...next, query: { ...next.query, filters: {}, page: 1 } };
        break;
      case 'set_sort':
        next = { ...next, query: { ...next.query, sort: action.sort, page: 1 } };
        break;
      case 'set_page':
        next = { ...next, query: { ...next.query, page: action.page } };
        break;
      case 'set_trend_mode':
        next = { ...next, trendMode: action.mode };
        break;
      case 'open_trip':
        next = { ...next, selectedTripId: action.tripId };
        break;
    }
  }
  return next;
}
