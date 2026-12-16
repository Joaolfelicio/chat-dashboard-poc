import { useLayoutEffect, useRef, useState } from 'react';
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
  summary: string;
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

const childFields = [
  ['title', 'Title'], ['state', 'Status'], ['dueDate', 'Due date'], ['assignee', 'Assignee'], ['required', 'Required'],
] as const;
const partFields = [...childFields, ['priority', 'Priority'], ['supplier', 'Supplier']] as const;
type ChildSortKey = typeof partFields[number][0];

function DetailSort({ label, value, change, fields }: {
  label: string;
  value: string;
  change: (value: string) => void;
  fields: readonly (readonly [ChildSortKey, string])[];
}) {
  return <label>{label} <select value={value} onChange={(event) => change(event.target.value)}>
    <option value="">Default order</option>
    {fields.flatMap(([key, name]) => [
      <option key={key + '.asc'} value={key + '.asc'}>{name} ascending</option>,
      <option key={key + '.desc'} value={key + '.desc'}>{name} descending</option>,
    ])}
  </select></label>;
}

function sortedChildren<T extends MaintenanceChild & { priority?: string; supplier?: string | null }>(rows: T[], choice: string) {
  if (!choice) return rows;
  const [key, direction] = choice.split('.') as [ChildSortKey, 'asc' | 'desc'];
  const priorities = ['low', 'normal', 'high'];
  return [...rows].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (left == null || right == null) return Number(left == null) - Number(right == null) || a.id.localeCompare(b.id);
    const relation = key === 'priority'
      ? priorities.indexOf(String(left)) - priorities.indexOf(String(right))
      : String(left).localeCompare(String(right), undefined, { sensitivity: 'base' });
    return (direction === 'asc' ? relation : -relation) || a.id.localeCompare(b.id);
  });
}

export function MaintenanceDetails({ detail, close }: { detail: MaintenanceJobDetail; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [stepSort, setStepSort] = useState('');
  const [partSort, setPartSort] = useState('');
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
    <h3>Summary</h3>
    <p>{detail.summary}</p>
    <h3>Checklist</h3>
    {detail.checklist.length > 1 && <DetailSort label="Checklist sort" value={stepSort} change={setStepSort} fields={childFields} />}
    {detail.checklist.length ? <ul>{sortedChildren(detail.checklist, stepSort).map((step) => <li key={step.id}>
      <strong>{step.title}</strong><ChildFacts child={step} />
      {step.waitingFor.length > 0 && <p>Waiting for {step.waitingFor.join(', ')}</p>}
    </li>)}</ul> : <p className="muted">No checklist steps.</p>}
    <h3>Parts orders</h3>
    {detail.partsOrders.length > 1 && <DetailSort label="Parts order sort" value={partSort} change={setPartSort} fields={partFields} />}
    {detail.partsOrders.length ? <ul>{sortedChildren(detail.partsOrders, partSort).map((order) => <li key={order.id}>
      <strong>{order.title}</strong><ChildFacts child={order} />
      <p>{order.priority} priority{order.supplier && ` · ${order.supplier}`}</p>
    </li>)}</ul> : <p className="muted">No parts orders.</p>}
  </aside>;
}
