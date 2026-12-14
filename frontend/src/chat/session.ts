import type { AssistantUsage } from '../api/assistantStream';
import type { AssistantSource, DashboardQuery, DashboardResult, FilterSet, TrendMode, TripDetail } from '../api/contracts';
import type { Interaction } from './interactions';
import { bikeShare } from '../dashboard/templates';
import type { FleetView } from './fleetState';

type Layout = 'split' | 'chat' | 'dashboard';

export interface ReplyTiming {
  interpretationMs: number;
  syncMs?: number;
  firstFeedbackMs?: number;
  firstTextMs?: number;
  modelMs?: number;
  usage?: AssistantUsage;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  assistantSource?: AssistantSource;
  replyTiming?: ReplyTiming;
}

export interface DashboardView {
  templateId: typeof bikeShare.id;
  query: DashboardQuery;
  snapshot: DashboardResult;
  trendMode: TrendMode;
  selectedTripId: number | null;
  lastOpenedTripId?: number;
  tripDetail?: TripDetail;
  layout: Layout;
  narrowPane: 'chat' | 'dashboard';
}

export interface ChatSession {
  id: string;
  title: string;
  transcript: Message[];
  draft: string;
  fromSuggestion?: boolean;
  pendingInteractionId?: string;
  pendingInteraction?: Interaction;
  failure?: { interaction: Interaction; message: string };
  dashboardRevision: number;
  rankedTripIds?: number[];
  previousCountFilters?: FilterSet;
  dashboard?: DashboardView;
  fleet?: FleetView;
}

export function newChat(number: number): ChatSession {
  return {
    id: crypto.randomUUID(),
    title: number < 26 ? `Chat ${String.fromCharCode(65 + number)}` : `Chat ${number + 1}`,
    transcript: [],
    draft: '',
    dashboardRevision: 0,
  };
}

export function startingView(snapshot: DashboardResult): DashboardView {
  return {
    templateId: bikeShare.id, query: bikeShare.startingView, snapshot,
    trendMode: 'line', selectedTripId: null, layout: 'split', narrowPane: 'dashboard',
  };
}

export function makeMessage(role: Message['role'], text: string, assistantSource?: AssistantSource): Message {
  return { id: crypto.randomUUID(), role, text, assistantSource };
}
