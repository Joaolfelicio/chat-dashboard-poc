import type { FleetOperation } from '../api/contracts';

export interface FleetQuery {
  templateId: 'fleet-maintenance';
  shopId: string;
  page: number;
  filters: Record<string, unknown>;
  sort?: FleetSort;
}

export interface FleetSort {
  field: string;
  direction: 'ascending' | 'descending';
}

export interface FleetField {
  id: string;
  label: string;
  kind: 'text' | 'date' | 'number' | 'choice';
  values?: string[];
}

export type FleetAssignment = 'any' | 'job' | 'checklist' | 'partsOrder';
export type FleetMatch = 'person' | 'startsWith' | 'contains';

export interface FleetAssigneeOptions {
  people: { personId: string; displayName: string; teamLabel: string }[];
  total: number;
  continuation: number | null;
}

export type FleetStatus = 'overdue' | 'blocked' | 'atRisk' | 'dueSoon' | 'onTrack' | 'complete';

export interface FleetRow {
  id: string;
  bikeId: string;
  title: string;
  status: FleetStatus;
  overdue: boolean;
  dueDate: string | null;
  assignee: string | null;
  waitingOn: string | null;
  checklistComplete: number;
  checklistTotal: number;
  partsFulfilled: number;
  partsTotal: number;
  action: { title: string; deadline: string | null } | null;
}

export interface FleetSnapshot {
  shopId: string;
  shopName: string;
  availableShops: { id: string; displayName: string }[];
  viewerName: string;
  counts: Record<FleetStatus, number>;
  priorities: FleetRow[];
  rows: FleetRow[];
  total: number;
  page: number;
  pageCount: number;
  filters: FleetQuery['filters'];
  sort?: FleetSort;
  fields: FleetField[];
}

export interface FleetAssigneeQuestion {
  shopId: string;
  scope: FleetAssignment;
  personIds: string[];
}

export interface FleetInterpretRequest {
  templateId: 'fleet-maintenance';
  message: string;
  dashboard: FleetQuery;
  recentMessages: { role: 'user' | 'assistant'; text: string }[];
  previousJobIds?: string[];
  previousPartsAnswer?: string;
  assigneeQuestion?: FleetAssigneeQuestion;
}

export interface FleetProposal {
  message: string;
  query?: FleetQuery;
  detailJobId?: string;
  answerJobIds?: string[];
  partsAnswer?: string;
  assigneeQuestion?: FleetAssigneeQuestion;
  openFirst: boolean;
}

export interface FleetView {
  query: FleetQuery;
  snapshot?: FleetSnapshot;
  undoQuery?: FleetQuery;
  partsAnswer?: string;
  requestedDetail?: { requestId: string; jobId: string };
  previousJobIds?: string[];
  assigneeQuestion?: FleetAssigneeQuestion;
  modelRevision?: number;
  layout: 'split' | 'chat' | 'dashboard';
  narrowPane: 'chat' | 'dashboard';
}

export function startFleet(): FleetView {
  return {
    query: { templateId: 'fleet-maintenance', shopId: 'shop-north', page: 1, filters: {} },
    layout: 'split', narrowPane: 'dashboard',
  };
}

export function fleetPreferences(view: FleetView): FleetView {
  const preferenceFields = new Set(view.snapshot?.fields
    .filter(({ kind }) => kind !== 'text').map(({ id }) => id) ?? []);
  const filters = Object.fromEntries(Object.entries(view.query.filters).filter(([id]) => preferenceFields.has(id)));
  const page = Object.keys(filters).length === Object.keys(view.query.filters).length ? view.query.page : 1;
  return {
    query: { templateId: 'fleet-maintenance', shopId: view.query.shopId, page, filters, sort: view.query.sort },
    layout: view.layout, narrowPane: view.narrowPane,
  };
}

export function fleetOperations(previous: FleetQuery, current: FleetQuery): FleetOperation[] {
  const operations: FleetOperation[] = [];
  for (const field of new Set([...Object.keys(previous.filters), ...Object.keys(current.filters)])) {
    const old = previous.filters[field];
    const next = current.filters[field] as { operator?: string } | undefined;
    if (JSON.stringify(old) === JSON.stringify(next)) continue;
    if (!next) operations.push({ kind: 'clear_filters', field });
    else operations.push({ kind: 'set_filters', field, mode: field === 'assignee' ? 'equals' : next.operator! });
  }
  if (previous.sort?.field !== current.sort?.field || previous.sort?.direction !== current.sort?.direction) {
    const field = current.sort?.field ?? previous.sort?.field;
    if (field) operations.push({ kind: 'set_sort', field, mode: current.sort?.direction ?? 'default' });
  }
  return operations;
}
