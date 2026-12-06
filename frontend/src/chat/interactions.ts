import { interpret, loadDashboard, loadTrip } from '../api/client';
import type { ActionKind, AssistantSource, DashboardAction } from '../api/contracts';
import { isSameQuery, reduceActions } from '../dashboard/actions';
import type { ChatSession, DashboardView } from './session';

export type SubmittedRequest =
  | { source: 'ui'; actions: DashboardAction[] }
  | { source: 'chat'; text: string; fromSuggestion?: boolean };

export interface Interaction {
  id: string;
  chatId: string;
  baseRevision: number;
  submittedRequest: SubmittedRequest;
}

export interface CommitNotice {
  interaction: Interaction;
  actionKinds: ActionKind[];
}

type Outcome = { message: string; assistantSource?: AssistantSource } & (
  | { kind: 'feedback' }
  | { kind: 'answer'; rankedTripIds?: number[] }
  | { kind: 'unchanged' }
  | { kind: 'commit'; view: DashboardView; notice: CommitNotice }
);

export async function resolveInteraction(task: Interaction, chat: ChatSession): Promise<Outcome> {
  const { submittedRequest } = task;
  const view = chat.dashboard;
  let actions: DashboardAction[];
  let assistantSource: AssistantSource | undefined;
  if (submittedRequest.source === 'chat') {
    const { proposal, source } = await interpret({
      message: submittedRequest.text,
      recentMessages: chat.transcript.slice(-4).map(({ role, text }) => ({ role, text })),
      dashboard: view ? {
        query: view.query,
        trendMode: view.trendMode,
        selectedTripId: view.selectedTripId,
        lastOpenedTripId: view.lastOpenedTripId,
        rankedTripIds: chat.rankedTripIds,
      } : null,
    });
    assistantSource = source;
    if (proposal.outcome === 'answer') return { kind: 'answer', message: proposal.message, assistantSource, rankedTripIds: proposal.rankedTripIds };
    if (proposal.outcome !== 'actions') return { kind: 'feedback', message: proposal.message, assistantSource };
    actions = proposal.actions;
  } else {
    actions = submittedRequest.actions;
  }
  if (!view) return { kind: 'feedback', message: 'Open Dashboards and choose Bike-share trips first.', assistantSource };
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
  const pages = requestedPages.map((query) => ({ query, result: loadDashboard(query) }));
  const trips = new Map([...requestedTrips].map((id) => [id, loadTrip(id)]));
  const [snapshot, detail] = await Promise.all([
    readDashboard ? pages.find(({ query }) => isSameQuery(query, tentative.query))?.result
      ?? loadDashboard(tentative.query) : view.snapshot,
    readTrip ? trips.get(tentative.selectedTripId!) : view.tripDetail,
    Promise.all([...pages.map(({ result }) => result), ...trips.values()]),
  ]);
  if (!readDashboard && !readTrip && tentative.trendMode === view.trendMode) {
    return { kind: 'unchanged', message: 'The dashboard already shows that view.', assistantSource };
  }
  const updated = {
    ...tentative, snapshot, tripDetail: detail,
    lastOpenedTripId: readTrip ? detail?.trip.id : view.lastOpenedTripId,
  };
  return {
    kind: 'commit', view: updated, message: confirm(actions, updated), assistantSource,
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
