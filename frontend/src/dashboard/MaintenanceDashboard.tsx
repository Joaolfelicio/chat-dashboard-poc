import { useEffect, useRef, useState } from 'react';
import { loadMaintenanceDetail } from '../api/client';
import type { FleetSnapshot, FleetStatus, FleetView } from '../chat/fleetState';
import { MaintenanceFilters, type FleetQueryChange } from './MaintenanceFilters';
import { MaintenanceDetails, type MaintenanceJobDetail, maintenanceDue as due, maintenanceStatusLabels as labels } from './MaintenanceDetails';

export function MaintenanceDashboard({ snapshot, showChat, expanded, toggleLayout, onPage, onQuery, onRetry, onUndo, failed, requestedDetail, clearDetail, onShop }: {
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
  onUndo?: () => void;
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
    <header className="dashboard-header fleet-heading">
      <div>
        <h2>Fleet maintenance</h2>
        {snapshot && (snapshot.availableShops.length > 1
          ? <label>Shop <select value={snapshot.shopId} onChange={(event) => onShop(event.target.value)}>
            {snapshot.availableShops.map((shop) => <option value={shop.id} key={shop.id}>{shop.displayName}</option>)}
          </select></label>
          : <p className="muted">{snapshot.shopName}</p>)}
      </div>
      <button type="button" className="narrow-control" onClick={showChat}>Chat</button>
      <button type="button" className="wide-control" onClick={toggleLayout}>{expanded ? 'Split view' : 'Expand dashboard'}</button>
    </header>
    {failed && <div role="alert">Could not load the maintenance queue. <button type="button" onClick={onRetry}>Try again</button></div>}
    {loading && <p role="status">Loading job details…</p>}
    {failedJob && <div role="alert">Could not open job details. <button type="button" onClick={() => void open(failedJob)}>Retry detail</button></div>}
    {!snapshot && !failed && <p role="status">Loading maintenance work…</p>}
    {snapshot && <>
      <div className="fleet-counts" aria-label="Status counts">
        {(Object.keys(labels) as FleetStatus[]).map(status => <button type="button" className={`fleet-card fleet-tone-${status}`} key={status}
          aria-pressed={(snapshot.filters.status as { value?: string } | undefined)?.value === status}
          onClick={() => {
            const filters = { ...snapshot.filters };
            if ((filters.status as { value?: string } | undefined)?.value === status) delete filters.status;
            else filters.status = { operator: 'equals', value: status };
            onQuery({ filters, sort: snapshot.sort });
          }}>
          <span className="fleet-card-label">{labels[status]}</span>
          <strong>{snapshot.counts[status]}</strong>
        </button>)}
      </div>
      <section className="fleet-section fleet-priority-section" aria-label="My priorities">
        <h3>My priorities</h3>
        {snapshot.priorities.length === 0 && <p className="muted">You have no urgent actions.</p>}
        {snapshot.priorities.length > 0 && <ul className="fleet-priorities">
          {snapshot.priorities.map(row => <li key={row.id}>
            <button type="button" className="fleet-priority-button" onClick={(event) => void open(row.id, event.currentTarget)}
              aria-label={`${row.bikeId} · ${row.title}${row.action?.title && row.action.title !== row.title ? `. ${row.action.title}` : ''}`}>
              <span className="fleet-priority-meta"><span>{row.bikeId}</span><span>{row.action?.deadline ? `Due ${due(row.action.deadline)}` : due(null)}</span></span>
              <strong>{row.action?.title ?? row.title}</strong>
              {row.action?.title !== row.title && <span className="fleet-priority-job">{row.title}</span>}
            </button>
          </li>)}
        </ul>}
      </section>
      <section className="fleet-section fleet-queue" aria-label="All accessible work">
        <div className="panel-heading fleet-queue-heading">
          <h3>All accessible work</h3><span className="fleet-result-count">{snapshot.total} jobs</span>
          {onUndo && <button type="button" onClick={onUndo}>Undo dashboard edit</button>}
        </div>
        <MaintenanceFilters snapshot={snapshot} apply={onQuery} />
        {snapshot.rows.length === 0 && <p className="fleet-empty">No jobs match the current filters.</p>}
        {snapshot.rows.length > 0 && <div className="fleet-table">
          <table role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Bike and job</th><th scope="col" role="columnheader">Status</th><th scope="col" role="columnheader">Due date</th><th scope="col" role="columnheader">Assigned to</th><th scope="col" role="columnheader">Waiting on</th><th scope="col" role="columnheader">Progress</th></tr></thead>
            <tbody role="rowgroup">
              {snapshot.rows.map(row => <tr key={row.id} role="row">
                <th scope="row" role="rowheader"><button type="button" className="fleet-job-link"
                  onClick={(event) => void open(row.id, event.currentTarget)}><span>{row.bikeId}</span><strong>{row.title}</strong></button></th>
                <td role="cell" className="fleet-job-status">
                  <span className={`fleet-badge fleet-${row.status}`}>{labels[row.status]}</span>
                  {row.overdue && row.status !== 'overdue' && <span className="fleet-badge fleet-overdue">Overdue</span>}
                </td>
                <td role="cell"><span className="fleet-cell-label" aria-hidden="true">Due date</span>{due(row.dueDate)}</td>
                <td role="cell"><span className="fleet-cell-label" aria-hidden="true">Assigned to</span>{row.assignee ?? 'Unassigned'}</td>
                <td role="cell"><span className="fleet-cell-label" aria-hidden="true">Waiting on</span>{row.waitingOn ?? '—'}</td>
                <td role="cell"><span className="fleet-cell-label" aria-hidden="true">Progress</span>
                  <span className="fleet-progress">{row.checklistComplete}/{row.checklistTotal} steps</span>
                  <span className="fleet-progress">{row.partsFulfilled}/{row.partsTotal} orders</span>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
        <nav className="fleet-pagination" aria-label="Maintenance pages">
          <button type="button" onClick={() => onPage(snapshot.page - 1)} disabled={snapshot.page <= 1}>Previous</button>
          <span>Page {snapshot.page} of {snapshot.pageCount}</span>
          <button type="button" onClick={() => onPage(snapshot.page + 1)} disabled={snapshot.page >= snapshot.pageCount}>Next</button>
        </nav>
      </section>
    </>}
  </section>{detail && <MaintenanceDetails key={detail.id} detail={detail} close={close} />}</>;
}
