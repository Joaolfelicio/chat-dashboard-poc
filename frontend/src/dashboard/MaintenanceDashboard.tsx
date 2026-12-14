import type { FleetSnapshot, FleetStatus } from '../chat/fleetState';
import { MaintenanceFilters, type FleetQueryChange } from './MaintenanceFilters';

const labels: Record<FleetStatus, string> = {
  overdue: 'Overdue', blocked: 'Blocked', atRisk: 'At risk',
  dueSoon: 'Due soon', onTrack: 'On track', complete: 'Complete',
};

function due(date: string | null | undefined) {
  return date ? new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(date)) : 'No deadline';
}

export function MaintenanceDashboard({ snapshot, showChat, expanded, toggleLayout, onPage, onQuery, onRetry, failed }: {
  snapshot?: FleetSnapshot;
  showChat: () => void;
  expanded: boolean;
  toggleLayout: () => void;
  onPage: (page: number) => void;
  onQuery: (change: FleetQueryChange) => void;
  onRetry: () => void;
  failed: boolean;
}) {
  return <section className="dashboard fleet-dashboard" aria-label="Fleet maintenance">
    <header className="dashboard-header">
      <div>
        <button type="button" className="narrow-control" onClick={showChat}>Chat</button>
        <h2>Fleet maintenance</h2>
        {snapshot && <p className="muted">{snapshot.shopName}</p>}
      </div>
      <button type="button" className="wide-control" onClick={toggleLayout}>{expanded ? 'Split view' : 'Expand dashboard'}</button>
    </header>
    {failed && <div role="alert">Could not load the maintenance queue. <button type="button" onClick={onRetry}>Try again</button></div>}
    {!snapshot && !failed && <p role="status">Loading maintenance work…</p>}
    {snapshot && <>
      <div className="fleet-counts" aria-label="Status counts">
        {(Object.keys(labels) as FleetStatus[]).map(status => <div className="fleet-card" key={status}>
          <span className="muted">{labels[status]}</span>
          <strong>{snapshot.counts[status]}</strong>
        </div>)}
      </div>
      <MaintenanceFilters snapshot={snapshot} apply={onQuery} />
      <section className="fleet-section" aria-label="My priorities">
        <h3>My priorities</h3>
        {snapshot.priorities.length === 0 && <p className="muted">You have no urgent actions.</p>}
        {snapshot.priorities.length > 0 && <ul className="fleet-priorities">
          {snapshot.priorities.map(row => <li key={row.id}>
            <span><strong>{row.bikeId}</strong> · {row.title}</span>
            <span>{row.action?.title} · {due(row.action?.deadline)}</span>
          </li>)}
        </ul>}
      </section>
      <section className="fleet-section" aria-label="All accessible work">
        <div className="panel-heading"><h3>All accessible work</h3><span className="muted">{snapshot.total} jobs</span></div>
        <div className="fleet-table">
          <table>
            <thead><tr><th scope="col">Bike and job</th><th scope="col">Status</th><th scope="col">Due date</th><th scope="col">Assigned to</th><th scope="col">Waiting on</th><th scope="col">Progress</th></tr></thead>
            <tbody>
              {snapshot.rows.map(row => <tr key={row.id}>
                <th scope="row"><strong>{row.bikeId}</strong><br />{row.title}</th>
                <td><span className={`fleet-badge fleet-${row.status}`}>{labels[row.status]}</span>
                  {row.overdue && row.status !== 'overdue' && <span className="fleet-badge fleet-overdue">Overdue</span>}</td>
                <td>{due(row.dueDate)}</td>
                <td>{row.assignee ?? 'Unassigned'}</td>
                <td>{row.waitingOn ?? '—'}</td>
                <td>{row.checklistComplete}/{row.checklistTotal} steps · {row.partsFulfilled}/{row.partsTotal} orders</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <nav className="fleet-pagination" aria-label="Maintenance pages">
          <button type="button" onClick={() => onPage(snapshot.page - 1)} disabled={snapshot.page <= 1}>Previous</button>
          <span>Page {snapshot.page} of {snapshot.pageCount}</span>
          <button type="button" onClick={() => onPage(snapshot.page + 1)} disabled={snapshot.page >= snapshot.pageCount}>Next</button>
        </nav>
      </section>
    </>}
  </section>;
}
