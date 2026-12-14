import { useEffect, useRef, useState } from 'react';
import { loadMaintenanceDetail } from '../api/client';
import type { FleetSnapshot, FleetStatus, FleetView } from '../chat/fleetState';
import { MaintenanceFilters, type FleetQueryChange } from './MaintenanceFilters';
import { MaintenanceDetails, type MaintenanceJobDetail, maintenanceDue as due, maintenanceStatusLabels as labels } from './MaintenanceDetails';

export function MaintenanceDashboard({ snapshot, showChat, expanded, toggleLayout, onPage, onQuery, onRetry, failed, requestedDetail, clearDetail, onShop }: {
  snapshot?: FleetSnapshot;
  requestedDetail?: FleetView['requestedDetail'];
  clearDetail: () => void;
  onShop: (id: string) => void;
  showChat: () => void;
  expanded: boolean;
  toggleLayout: () => void;
  onPage: (page: number) => void;
  onQuery: (change: FleetQueryChange) => void;
  onRetry: () => void;
  failed: boolean;
}) {
  const [detail, setDetail] = useState<MaintenanceJobDetail>();
  const [loading, setLoading] = useState(false);
  const [failedJob, setFailedJob] = useState<string>();
  const request = useRef(0);
  const opener = useRef<HTMLElement | null>(null);

  async function open(jobId: string, source?: HTMLElement) {
    if (!snapshot) return;
    if (source) opener.current = source;
    const id = ++request.current;
    setLoading(true);
    setFailedJob(undefined);
    try {
      const result = await loadMaintenanceDetail(snapshot.shopId, jobId);
      if (id === request.current) setDetail(result);
    } catch {
      if (id === request.current) setFailedJob(jobId);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  const lastRequested = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!requestedDetail || lastRequested.current === requestedDetail.requestId) return;
    lastRequested.current = requestedDetail.requestId;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void open(requestedDetail.jobId);
  }, [requestedDetail]);

  function close() {
    clearDetail();
    setDetail(undefined);
    requestAnimationFrame(() => opener.current?.focus());
  }

  return <><section className="dashboard fleet-dashboard" aria-label="Fleet maintenance" inert={Boolean(detail)}>
    <header className="dashboard-header">
      <div>
        <button type="button" className="narrow-control" onClick={showChat}>Chat</button>
        <h2>Fleet maintenance</h2>
        {snapshot && (snapshot.availableShops.length > 1
          ? <label>Shop <select value={snapshot.shopId} onChange={(event) => onShop(event.target.value)}>
            {snapshot.availableShops.map((shop) => <option value={shop.id} key={shop.id}>{shop.displayName}</option>)}
          </select></label>
          : <p className="muted">{snapshot.shopName}</p>)}
      </div>
      <button type="button" className="wide-control" onClick={toggleLayout}>{expanded ? 'Split view' : 'Expand dashboard'}</button>
    </header>
    {failed && <div role="alert">Could not load the maintenance queue. <button type="button" onClick={onRetry}>Try again</button></div>}
    {loading && <p role="status">Loading job details…</p>}
    {failedJob && <div role="alert">Could not open job details. <button type="button" onClick={() => void open(failedJob)}>Retry detail</button></div>}
    {!snapshot && !failed && <p role="status">Loading maintenance work…</p>}
    {snapshot && <>
      <div className="fleet-counts" aria-label="Status counts">
        {(Object.keys(labels) as FleetStatus[]).map(status => <button type="button" className="fleet-card" key={status}
          aria-pressed={(snapshot.filters.status as { value?: string } | undefined)?.value === status}
          onClick={() => {
            const filters = { ...snapshot.filters };
            if ((filters.status as { value?: string } | undefined)?.value === status) delete filters.status;
            else filters.status = { operator: 'equals', value: status };
            onQuery({ filters, sort: snapshot.sort });
          }}>
          <span className="muted">{labels[status]}</span>
          <strong>{snapshot.counts[status]}</strong>
        </button>)}
      </div>
      <MaintenanceFilters snapshot={snapshot} apply={onQuery} />
      <section className="fleet-section" aria-label="My priorities">
        <h3>My priorities</h3>
        {snapshot.priorities.length === 0 && <p className="muted">You have no urgent actions.</p>}
        {snapshot.priorities.length > 0 && <ul className="fleet-priorities">
          {snapshot.priorities.map(row => <li key={row.id}>
            <button type="button" className="trip-link" onClick={(event) => void open(row.id, event.currentTarget)}>{row.bikeId} · {row.title}</button>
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
                <th scope="row"><button type="button" className="trip-link" onClick={(event) => void open(row.id, event.currentTarget)}>{row.bikeId} · {row.title}</button></th>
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
  </section>{detail && <MaintenanceDetails key={detail.id} detail={detail} close={close} />}</>;
}
