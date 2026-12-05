import { describe, expect, it } from 'vitest';
import type { DashboardResult } from '../api/contracts';
import { startingView } from '../chat/session';
import { reduceActions } from './actions';

const result: DashboardResult = {
  metrics: { matchingTrips: 0, activeStations: 0, weekendShare: null, averageDurationMinutes: null },
  charts: { weekly: [], station: [], dayOfWeek: [], duration: [], bikeType: [] },
  table: { page: 1, pageSize: 8, pageCount: 1, rows: [] },
};

describe('dashboard action reduction', () => {
  it('applies a requested page after the filter and sort resets', () => {
    const view = startingView(result);
    const next = reduceActions(view, [
      { kind: 'set_filters', patch: { station: 'downtown', text: ' Central ' } },
      { kind: 'set_sort', sort: 'duration_desc' },
      { kind: 'set_page', page: 2 },
      { kind: 'set_trend_mode', mode: 'bar' },
    ]);
    expect(next.query).toMatchObject({ page: 2, sort: 'duration_desc', filters: { station: 'downtown', text: 'Central' } });
    expect(next.trendMode).toBe('bar');
    expect(view.query).toMatchObject({ page: 1, sort: 'fixture', filters: {} });
    expect(next.snapshot).toBe(result);
  });

  it('preserves omitted filters and clears explicit nulls', () => {
    const original = reduceActions(startingView(result), [{ kind: 'set_filters', patch: { text: 'Union', dayType: 'weekend' } }]);
    const next = reduceActions(original, [{ kind: 'set_filters', patch: { text: null } }]);
    expect(next.query.filters).toEqual({ dayType: 'weekend' });
    expect(original.query.filters).toEqual({ text: 'Union', dayType: 'weekend' });
  });
});
