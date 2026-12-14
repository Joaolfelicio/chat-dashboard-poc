import { useLayoutEffect, useRef } from 'react';
import type { FleetStatus } from '../chat/fleetState';

export interface MaintenanceJobDetail {
  id: string;
  bikeId: string;
  title: string;
  status: FleetStatus;
  overdue: boolean;
  dueDate: string | null;
  assignee: string | null;
  blocker: string | null;
  checklist: (MaintenanceChild & { waitingFor: string[] })[];
  partsOrders: (MaintenanceChild & { priority: string; supplier: string | null })[];
}

interface MaintenanceChild {
  id: string;
  title: string;
  state: string;
  dueDate: string | null;
  assignee: string | null;
  required: boolean;
}

export const maintenanceStatusLabels: Record<FleetStatus, string> = {
  overdue: 'Overdue', blocked: 'Blocked', atRisk: 'At risk',
  dueSoon: 'Due soon', onTrack: 'On track', complete: 'Complete',
};

export function maintenanceDue(date: string | null | undefined) {
  return date ? new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(date)) : 'No deadline';
}

function ChildFacts({ child }: { child: MaintenanceChild }) {
  return <p className="muted">{child.state === 'inProgress' ? 'In progress' : child.state}
    {' · '}{child.assignee ?? 'Unassigned'}{' · '}{maintenanceDue(child.dueDate)}
    {' · '}{child.required ? 'Required' : 'Optional'}</p>;
}

export function MaintenanceDetails({ detail, close }: { detail: MaintenanceJobDetail; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus(), [detail.id]);
  return <aside className="trip-details fleet-detail" aria-labelledby="fleet-detail-heading"
    onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
    <header className="panel-heading">
      <h2 id="fleet-detail-heading" ref={heading} tabIndex={-1}>{detail.bikeId}</h2>
      <button type="button" className="icon-button" aria-label="Close job details" onClick={close}>×</button>
    </header>
    <h3>{detail.title}</h3>
    <dl className="trip-summary">
      <div><dt>Status</dt><dd>{maintenanceStatusLabels[detail.status]}</dd>
        {detail.overdue && detail.status !== 'overdue' && <dd className="fleet-badge fleet-overdue">Overdue</dd>}</div>
      <div><dt>Deadline</dt><dd>{maintenanceDue(detail.dueDate)}</dd></div>
      <div><dt>Job owner</dt><dd>{detail.assignee ?? 'Unassigned'}</dd></div>
      {detail.blocker && <div><dt>Waiting on</dt><dd>{detail.blocker}</dd></div>}
    </dl>
    <h3>Checklist</h3>
    {detail.checklist.length ? <ul>{detail.checklist.map((step) => <li key={step.id}>
      <strong>{step.title}</strong><ChildFacts child={step} />
      {step.waitingFor.length > 0 && <p>Waiting for {step.waitingFor.join(', ')}</p>}
    </li>)}</ul> : <p className="muted">No checklist steps.</p>}
    <h3>Parts orders</h3>
    {detail.partsOrders.length ? <ul>{detail.partsOrders.map((order) => <li key={order.id}>
      <strong>{order.title}</strong><ChildFacts child={order} />
      <p>{order.priority} priority{order.supplier && ` · ${order.supplier}`}</p>
    </li>)}</ul> : <p className="muted">No parts orders.</p>}
  </aside>;
}
