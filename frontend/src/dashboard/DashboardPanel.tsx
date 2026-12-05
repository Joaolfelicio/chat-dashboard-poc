import type { DashboardAction } from '../api/contracts';
import { Filters } from './Filters';
import type { DashboardView } from '../chat/session';
import { Charts } from './Charts';
import { bikeShare } from './templates';
import { TripTable } from './TripTable';

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function activeWindow(view: DashboardView) {
  const from = [view.query.filters.dateFrom ?? '', '2026-04-06'].sort().at(-1)!;
  const to = [view.query.filters.dateTo ?? '2026-06-28', '2026-06-28'].sort()[0];
  return from <= to ? `${dateFormat.format(new Date(from))} – ${dateFormat.format(new Date(to))}` : 'Outside the sample period';
}

export function DashboardPanel({ view, browse, showChat, toggleLayout, obscured, apply }: {
  view: DashboardView; browse: () => void; showChat: () => void; toggleLayout: () => void; obscured: boolean; apply: (action: DashboardAction) => void;
}) {
  const { snapshot } = view;
  const { averageDurationMinutes, activeStations, matchingTrips, weekendShare } = snapshot.metrics;
  const metrics = [
    ['Matching trips', String(matchingTrips), 'metric-matching-trips'],
    ['Avg. duration', averageDurationMinutes === null ? '—' : `${averageDurationMinutes.toFixed(1)} min`],
    ['Active stations', String(activeStations)],
    ['Weekend rides', weekendShare === null ? '—' : `${Math.round(weekendShare * 100)}%`],
  ];
  return <section className="dashboard" aria-labelledby="dashboard-heading" inert={obscured}>
    <header className="dashboard-header">
      <div><button type="button" className="narrow-return" onClick={showChat}>← Chat</button>
        <h2 id="dashboard-heading">{bikeShare.title}</h2></div>
      <div className="dashboard-controls">
        <button type="button" className="wide-control" onClick={toggleLayout}>
          {view.layout === 'dashboard' ? 'Split view' : 'Expand dashboard'}
        </button>
        <button type="button" onClick={browse}>Browse dashboards</button>
      </div>
    </header>
    <Filters filters={view.query.filters} apply={apply} />
    <div className="metric-grid">
      {metrics.map(([label, value, testId]) => <article key={label} className="metric" data-testid="metric">
        <h3>{label}</h3><strong data-testid={testId}>{value}</strong>
      </article>)}
    </div>
    <Charts charts={snapshot.charts} mode={view.trendMode} windowLabel={activeWindow(view)} onMode={(mode) => apply({ kind: 'set_trend_mode', mode })} />
    <TripTable table={snapshot.table} sort={view.query.sort} selectedTripId={view.selectedTripId} apply={apply} />
  </section>;
}
