import { interpret, loadDashboard, loadDashboardRows, loadTrip } from '../api/client';
import type { ActionKind, AssistantSource, DashboardAction, FilterSet, FleetOperation } from '../api/contracts';
import { hasSameDashboardFilters, isSameQuery, reduceActions } from '../dashboard/actions';
import type { ChatSession, DashboardView, ReplyTiming } from './session';

export type SubmittedRequest =
  | { source: 'ui'; actions: DashboardAction[] }
  | { source: 'chat'; text: string; fromSuggestion?: boolean };

export interface Interaction {
  id: string;
  chatId: string;
  baseRevision: number;
  submittedRequest: SubmittedRequest;
}

export type CommitNotice =
  | { interaction: Interaction; actionKinds: ActionKind[] }
  | { interactionId: string; source: 'ui' | 'chat'; fromSuggestion?: boolean; operations: FleetOperation[] };

type Outcome = { message: string; assistantSource?: AssistantSource; replyTiming?: ReplyTiming } & (
  | { kind: 'feedback' }
  | { kind: 'answer'; rankedTripIds?: number[]; countFilters?: FilterSet }
  | { kind: 'commit'; view: DashboardView; notice: CommitNotice }
);

type InteractionProgress = { phase: 'syncing' } | { text: string };

export async function resolveInteraction(
  task: Interaction, chat: ChatSession, onProgress: (progress: InteractionProgress) => void,
): Promise<Outcome> {
  const { submittedRequest } = task;
  const view = chat.dashboard;
  let actions: DashboardAction[];
  let assistantSource: AssistantSource | undefined;
  let replyTiming: ReplyTiming | undefined;
  if (submittedRequest.source === 'chat') {
    const started = performance.now();
    let firstFeedbackMs: number | undefined;
    let firstTextMs: number | undefined;
    const { proposal, source, modelMs, usage } = await interpret({
      message: submittedRequest.text,
      recentMessages: chat.transcript.slice(-4).map(({ role, text }) => ({ role, text })),
      dashboard: view ? {
        query: view.query,
        trendMode: view.trendMode,
        selectedTripId: view.selectedTripId,
        lastOpenedTripId: view.lastOpenedTripId,
        rankedTripIds: chat.rankedTripIds,
        previousCountFilters: chat.previousCountFilters,
      } : null,
    }, (progress) => {
      if ('phase' in progress) {
        firstFeedbackMs ??= performance.now() - started;
      } else if (progress.text.length) {
        firstTextMs ??= performance.now() - started;
        onProgress(progress);
      }
    });
    replyTiming = {
      interpretationMs: performance.now() - started, firstFeedbackMs, firstTextMs, modelMs, usage,
    };
    assistantSource = source;
    if (proposal.outcome === 'answer') {
      return { kind: 'answer', message: proposal.message, assistantSource, replyTiming,
        rankedTripIds: proposal.rankedTripIds, countFilters: proposal.countFilters };
    }
    if (proposal.outcome !== 'actions') return { kind: 'feedback', message: proposal.message, assistantSource, replyTiming };
    actions = proposal.actions;
  } else {
    actions = submittedRequest.actions;
  }
  if (!view) return { kind: 'feedback', message: 'Open Dashboards and choose Bike-share trips first.', assistantSource, replyTiming };
  let tentative = view;
  const requestedPages: DashboardView['query'][] = [];
  const requestedTrips = new Set<number>();
  for (const action of actions) {
    tentative = reduceActions(tentative, [action]);
    if (action.kind === 'set_page' && !isSameQuery(view.query, tentative.query)
        && !requestedPages.some((query) => isSameQuery(query, tentative.query))) {
      requestedPages.push(tentative.query);
    }
    if (action.kind === 'open_trip' && action.tripId !== view.selectedTripId) {
      requestedTrips.add(action.tripId);
    }
  }

  const readDashboard = !isSameQuery(view.query, tentative.query);
  const readTrip = view.selectedTripId !== tentative.selectedTripId && tentative.selectedTripId !== null;
  const refreshSummary = !hasSameDashboardFilters(view.query, tentative.query);
  const syncing = readDashboard || readTrip || requestedPages.length > 0 || requestedTrips.size > 0
    || tentative.trendMode !== view.trendMode;
  const syncStarted = performance.now();
  if (syncing && submittedRequest.source === 'chat') onProgress({ phase: 'syncing' });
  const pages = requestedPages
    .filter(query => !refreshSummary || !isSameQuery(query, tentative.query))
    .map(query => ({ query, result: loadDashboardRows(query) }));
  const trips = new Map([...requestedTrips].map(id => [id, loadTrip(id)]));
  const readSnapshot = async () => {
    if (!readDashboard) return view.snapshot;
    if (refreshSummary) return loadDashboard(tentative.query);
    const rows = await (pages.find(({ query }) => isSameQuery(query, tentative.query))?.result
      ?? loadDashboardRows(tentative.query));
    return {
      ...view.snapshot,
      table: { ...view.snapshot.table, page: tentative.query.page, rows },
    };
  };
  const [snapshot, detail] = await Promise.all([
    readSnapshot(),
    readTrip ? trips.get(tentative.selectedTripId!) : view.tripDetail,
    Promise.all([...pages.map(({ result }) => result), ...trips.values()]),
  ]);
  if (replyTiming && syncing) replyTiming.syncMs = performance.now() - syncStarted;
  if (!readDashboard && !readTrip && tentative.trendMode === view.trendMode) {
    return { kind: 'feedback', message: 'The dashboard already shows that view.', assistantSource, replyTiming };
  }
  const updated = {
    ...tentative, snapshot, tripDetail: detail,
    lastOpenedTripId: readTrip ? detail?.trip.id : view.lastOpenedTripId,
  };
  return {
    kind: 'commit', view: updated, message: confirm(actions, updated), assistantSource, replyTiming,
    notice: { interaction: task, actionKinds: [...new Set(actions.map(({ kind }) => kind))] },
  };
}

function confirm(actions: DashboardAction[], view: DashboardView) {
  const changes: string[] = [];
  for (const action of actions) {
    switch (action.kind) {
      case 'set_filters': changes.push(`Updated filters. ${view.snapshot.metrics.matchingTrips} matching trips.`); break;
      case 'clear_filters': changes.push('Cleared filters.'); break;
      case 'set_sort': changes.push('Updated duration sort.'); break;
      case 'set_page': changes.push(`Opened page ${view.query.page}.`); break;
      case 'set_trend_mode': changes.push(`Changed the trend to ${view.trendMode === 'bar' ? 'bars' : 'a line'}.`); break;
      case 'open_trip':
        if (view.selectedTripId === action.tripId) changes.push(`Opened trip #${action.tripId}.`);
        break;
    }
  }
  return [...new Set(changes)].join(' ');
}
