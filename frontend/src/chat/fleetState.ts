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

export interface FleetInterpretRequest {
  templateId: 'fleet-maintenance';
  message: string;
  dashboard: FleetQuery;
  recentMessages: { role: 'user' | 'assistant'; text: string }[];
  previousJobIds?: string[];
}

export interface FleetProposal {
  message: string;
  query?: FleetQuery;
  detailJobId?: string;
  answerJobIds?: string[];
  openFirst: boolean;
}

export interface FleetView {
  query: FleetQuery;
  snapshot?: FleetSnapshot;
  requestedDetail?: { requestId: string; jobId: string };
  previousJobIds?: string[];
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
  return {
    query: { templateId: 'fleet-maintenance', shopId: view.query.shopId, page: Object.keys(view.query.filters).length ? 1 : view.query.page, filters: {}, sort: view.query.sort },
    layout: view.layout, narrowPane: view.narrowPane,
  };
}
