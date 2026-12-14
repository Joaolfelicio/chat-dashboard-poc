export const templateId = 'bike-share' as const;

export const stations = [
  ['central', 'Central'],
  ['market', 'Market'],
  ['union', 'Union'],
  ['riverside', 'Riverside'],
  ['west-park', 'West Park'],
  ['lakeside', 'Lakeside'],
] as const;

export type StationId = typeof stations[number][0];
export type StationFilter = StationId | 'downtown';
export type BikeType = 'classic' | 'e-bike';
const assistantSources = ['rust_rule', 'rust_parser', 'dotnet_parser', 'decision', 'structured_model'] as const;
export type AssistantSource = typeof assistantSources[number];

export function isAssistantSource(value: unknown): value is AssistantSource {
  return assistantSources.some(source => source === value);
}

export type DayType = 'weekday' | 'weekend';
export type DayOfWeek = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
export type Sort = 'fixture' | 'duration_asc' | 'duration_desc';
export type TrendMode = 'line' | 'bar';

export interface FilterSet {
  dateFrom?: string | null;
  dateTo?: string | null;
  text?: string | null;
  station?: StationFilter | null;
  destinationStation?: StationId | null;
  dayType?: DayType | null;
  dayOfWeek?: DayOfWeek | null;
  bikeType?: BikeType | null;
  minDurationMinutes?: number | null;
}

export interface DashboardQuery {
  templateId: typeof templateId;
  filters: FilterSet;
  sort: Sort;
  page: number;
}

export interface Bucket {
  key: string;
  label: string;
  count: number;
}

export interface TripRow {
  id: number;
  serviceDate: string;
  originStation: string;
  destinationStation?: string;
  bikeType: BikeType;
  durationMinutes: number;
}

export interface TripDetail {
  trip: TripRow;
  destinationStation: string;
  departureTime: string;
  arrivalTime: string;
  distanceKm: number;
}

export interface DashboardResult {
  metrics: {
    matchingTrips: number;
    averageDurationMinutes: number | null;
    activeStations: number;
    weekendShare: number | null;
  };
  charts: Record<'weekly' | 'station' | 'dayOfWeek' | 'duration' | 'bikeType', Bucket[]>;
  table: { page: number; pageSize: 8; pageCount: number; rows: TripRow[] };
}

export type DashboardAction =
  | { kind: 'set_filters'; patch: FilterSet }
  | { kind: 'clear_filters' }
  | { kind: 'set_sort'; sort: Sort }
  | { kind: 'set_page'; page: number }
  | { kind: 'set_trend_mode'; mode: TrendMode }
  | { kind: 'open_trip'; tripId: number };

export type ActionKind = DashboardAction['kind'];
export type Interpretation =
  | { outcome: 'actions'; actions: DashboardAction[] }
  | { outcome: 'answer'; message: string; rankedTripIds?: number[]; countFilters?: FilterSet }
  | { outcome: 'clarify' | 'unsupported'; message: string };

export interface InterpretRequest {
  message: string;
  recentMessages: { role: 'user' | 'assistant'; text: string }[];
  dashboard: {
    query: DashboardQuery;
    trendMode: TrendMode;
    selectedTripId: number | null;
    lastOpenedTripId?: number;
    rankedTripIds?: number[];
    previousCountFilters?: FilterSet;
  } | null;
}

interface AdoptionMetadata {
  interactionId: string;
  sessionId: string;
  occurredAt: string;
  actionKinds: ActionKind[];
}

export type FleetOperation =
  | { kind: 'set_filters'; field: string; mode: string }
  | { kind: 'clear_filters'; field: string }
  | { kind: 'set_sort'; field: string; mode: 'ascending' | 'descending' | 'default' };

export type AdoptionEvent = AdoptionMetadata & (
  | { templateId: typeof templateId }
  | { templateId: 'fleet-maintenance'; operations: FleetOperation[] }
) & (
  | { source: 'ui' }
  | { source: 'chat'; fromSuggestion?: boolean }
);
