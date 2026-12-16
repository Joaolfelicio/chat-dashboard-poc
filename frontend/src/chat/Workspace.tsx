import { useEffect, useRef, useState } from 'react';
import { ApiError, interpretFleet, loadDashboard, loadFleetDashboard } from '../api/client';
import { DashboardPanel } from '../dashboard/DashboardPanel';
import { MaintenanceDashboard } from '../dashboard/MaintenanceDashboard';
import { TripDetails } from '../dashboard/TripDetails';
import { DashboardPicker } from '../dashboard/DashboardPicker';
import { bikeShare, fleetMaintenance } from '../dashboard/templates';
import { AssistantRuntime, Transcript } from './AssistantRuntime';
import { Composer } from './Composer';
import { ChatList } from './ChatList';
import { type CommitNotice, type Interaction, type SubmittedRequest, resolveInteraction } from './interactions';
import { type ChatSession, type DashboardView, type ReplyTiming, makeMessage, newChat, startingView } from './session';
import { persistWorkspace, restoreWorkspace } from './sessionStorage';
import { fleetOperations, startFleet, type FleetQuery, type FleetView } from './fleetState';

export function Workspace({ onCommit }: { onCommit?: (notice: CommitNotice) => void }) {
  const [initial] = useState(() => restoreWorkspace(sessionStorage));
  const [chats, setChats] = useState(initial.chats);
  const [activeId, setActiveId] = useState(initial.activeId);
  const [picker, setPicker] = useState(false);
  const [loadingIds, setLoadingIds] = useState<string[]>([]);
  const [progress, setProgress] = useState<Record<string, { interactionId: string; phase: 'interpreting' | 'syncing'; text: string }>>({});
  const [attachErrors, setAttachErrors] = useState<Record<string, string>>({});
  const leavingPage = useRef(false);
  const viewportRoot = useRef<HTMLDivElement>(null);
  const latest = useRef(chats);
  const detailOpeners = useRef(new Map<string, HTMLElement>());
  const latestActive = useRef(activeId);
  const fleetReads = useRef(new Map<string, string>());
  const chat = chats.find(({ id }) => id === activeId) ?? chats[0];
  const activeFleet = chat.fleet;

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = viewportRoot.current;
    const resize = () => {
      if (viewport.scale === 1) root?.style.setProperty('--visual-height', `${viewport.height}px`);
      else root?.style.removeProperty('--visual-height');
    };
    viewport.addEventListener('resize', resize);
    resize();
    return () => viewport.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    // Fetch may reject on reload before the previous page stops executing callbacks.
    const leave = () => { leavingPage.current = true; };
    const returnToPage = () => { leavingPage.current = false; };
    window.addEventListener('beforeunload', leave);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', returnToPage);
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', returnToPage);
    };
  }, []);

  function replaceChats(next: ChatSession[]) {
    latest.current = next;
    setChats(next);
    persistWorkspace(sessionStorage, { chats: next, activeId: latestActive.current });
  }

  function updateChat(id: string, edit: (chat: ChatSession) => ChatSession) {
    replaceChats(latest.current.map((item) => item.id === id ? edit(item) : item));
  }

  function switchChat(id: string) {
    latestActive.current = id;
    setActiveId(id);
    setPicker(false);
    persistWorkspace(sessionStorage, { chats: latest.current, activeId: id });
  }

  async function attach(template: typeof bikeShare.id | typeof fleetMaintenance.id) {
    if (chat.dashboard || chat.fleet) {
      setPicker(false);
      editView({ narrowPane: 'dashboard' });
      return;
    }
    if (loadingIds.includes(chat.id)) return;
    const origin = chat.id;
    setLoadingIds((ids) => [...ids, origin]);
    setAttachErrors((errors) => ({ ...errors, [origin]: '' }));
    try {
      if (template === fleetMaintenance.id) {
        const view = startFleet();
        const snapshot = await loadFleetDashboard(view.query);
        updateChat(origin, (item) => ({ ...item, fleet: { ...view, snapshot }, dashboardRevision: item.dashboardRevision + 1 }));
      } else {
        const snapshot = await loadDashboard(bikeShare.startingView);
        updateChat(origin, (item) => ({ ...item, dashboard: startingView(snapshot), dashboardRevision: item.dashboardRevision + 1 }));
      }
      if (latestActive.current === origin) {
        setPicker(false);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not attach this dashboard.';
      setAttachErrors((errors) => ({ ...errors, [origin]: message }));
    } finally {
      setLoadingIds((ids) => ids.filter((id) => id !== origin));
    }
  }

  async function readFleet(origin: string, view: FleetView, query: FleetQuery, undo = false) {
    const id = crypto.randomUUID();
    fleetReads.current.set(origin, id);
    setAttachErrors((errors) => ({ ...errors, [origin]: '' }));
    try {
      const snapshot = await loadFleetDashboard(query).catch((cause: unknown) => {
        if (undo && query.page > 1 && cause instanceof ApiError && cause.code === 'page_out_of_range') {
          return loadFleetDashboard({ ...query, page: 1 });
        }
        throw cause;
      });
      if (fleetReads.current.get(origin) !== id || leavingPage.current) return;
      if (latest.current.find((item) => item.id === origin)?.fleet?.query !== view.query) return;
      const committed = { ...query, page: snapshot.page, filters: snapshot.filters, sort: snapshot.sort };
      const operations = fleetOperations(view.query, committed);
      const changed = operations.length > 0 || committed.page !== view.query.page;
      updateChat(origin, (item) => ({
        ...item, dashboardRevision: item.dashboardRevision + 1,
        fleet: query.shopId === view.query.shopId
          ? { ...item.fleet!, query: committed, snapshot, undoQuery: undo || changed ? undefined : item.fleet?.undoQuery }
          : { ...view, query: committed, snapshot, requestedDetail: undefined, previousJobIds: undefined,
            assigneeQuestion: undefined, modelRevision: undefined, undoQuery: undefined, partsAnswer: undefined },
      }));
      if (view.snapshot && query.shopId === view.query.shopId && operations.length) onCommit?.({ interactionId: id, source: 'ui', operations });
    } catch (cause) {
      if (fleetReads.current.get(origin) === id && !leavingPage.current) {
        const message = cause instanceof Error ? cause.message : 'Could not load this dashboard.';
        setAttachErrors((errors) => ({ ...errors, [origin]: message }));
      }
    }
  }

  useEffect(() => {
    if (activeFleet && !activeFleet.snapshot) {
      void readFleet(chat.id, activeFleet, activeFleet.query);
    }
  }, [chat.id, activeFleet?.query]);

  async function submitFleet(current: ChatSession, view: FleetView, request: Extract<SubmittedRequest, { source: 'chat' }>, retry?: Interaction) {
    const chatId = current.id;
    const interaction = { id: retry?.id ?? crypto.randomUUID(), chatId, baseRevision: current.dashboardRevision, submittedRequest: request };
    const existingRead = fleetReads.current.get(chatId);
    const started = performance.now();
    let firstFeedbackMs: number | undefined;
    let firstTextMs: number | undefined;
    const recent = view.modelRevision === current.dashboardRevision
      ? (retry ? current.transcript.slice(0, -1) : current.transcript) : [];
    const isPending = () => !leavingPage.current && latest.current.find((item) => item.id === chatId)?.pendingInteractionId === interaction.id;
    const stillCurrent = () => isPending() && fleetReads.current.get(chatId) === existingRead
      && latest.current.find((item) => item.id === chatId)?.dashboardRevision === interaction.baseRevision;

    updateChat(chatId, (item) => ({
      ...item, draft: '', fromSuggestion: undefined, failure: undefined,
      pendingInteraction: interaction, pendingInteractionId: interaction.id,
      transcript: retry ? item.transcript : [...item.transcript, makeMessage('user', request.text)],
    }));
    setProgress((active) => ({ ...active, [chatId]: { interactionId: interaction.id, phase: 'interpreting', text: '' } }));
    try {
      const response = await interpretFleet({
        templateId: 'fleet-maintenance', message: request.text, dashboard: view.query,
        recentMessages: recent.slice(-6).map(({ role, text }) => ({ role, text: text.slice(0, 1500) })),
        assigneeQuestion: view.modelRevision === current.dashboardRevision ? view.assigneeQuestion : undefined,
        previousJobIds: view.modelRevision === current.dashboardRevision ? view.previousJobIds : undefined,
        previousPartsAnswer: view.partsAnswer,
      }, (event) => {
        if (!stillCurrent()) return;
        firstFeedbackMs ??= performance.now() - started;
        if ('text' in event && event.text.trim()) firstTextMs ??= performance.now() - started;
        setProgress((active) => {
          const progress = active[chatId];
          if (progress?.interactionId !== interaction.id) return active;
          return { ...active, [chatId]: 'text' in event ? { ...progress, text: progress.text + event.text } : progress };
        });
      });
      const timing: ReplyTiming = {
        interpretationMs: performance.now() - started, firstFeedbackMs, firstTextMs,
        modelMs: response.modelMs, usage: response.usage,
      };
      const proposal = response.proposal;
      if (!stillCurrent()) throw new Error('The dashboard changed while this was running. Retry to use the current view.');
      let snapshot = view.snapshot;
      let query = view.query;
      if (proposal.query) {
        if (proposal.query.shopId !== view.query.shopId || proposal.query.templateId !== view.query.templateId) {
          throw new Error('The assistant returned a different dashboard scope.');
        }
        setProgress((active) => ({ ...active, [chatId]: { interactionId: interaction.id, phase: 'syncing', text: '' } }));
        const syncStarted = performance.now();
        snapshot = await loadFleetDashboard(proposal.query);
        timing.syncMs = performance.now() - syncStarted;
        query = { ...proposal.query, filters: snapshot.filters, sort: snapshot.sort };
      }
      if (!stillCurrent()) throw new Error('The dashboard changed while this was running. Retry to use the current view.');
      const target = proposal.openFirst ? snapshot?.rows[0]?.id : proposal.detailJobId;
      const confirmation = proposal.query ? `Updated the dashboard. ${snapshot?.total ?? 0} matching jobs.` : '';
      const message = [confirmation, proposal.message, target && 'Opening job details.'].filter(Boolean).join(' ');
      if (proposal.query) setAttachErrors((errors) => ({ ...errors, [chatId]: '' }));
      updateChat(chatId, (item) => ({
        ...clearPending(item, interaction.id),
        dashboardRevision: item.dashboardRevision + (proposal.query ? 1 : 0),
        fleet: {
          ...item.fleet!, query, snapshot,
          undoQuery: proposal.query ? view.query : view.undoQuery,
          partsAnswer: proposal.partsAnswer ?? (proposal.query || proposal.answerJobIds ? undefined : view.partsAnswer),
          assigneeQuestion: proposal.assigneeQuestion ?? undefined,
          modelRevision: item.dashboardRevision + (proposal.query ? 1 : 0),
          previousJobIds: proposal.answerJobIds ?? (view.modelRevision === current.dashboardRevision ? view.previousJobIds : undefined),
          ...(target ? { requestedDetail: { requestId: crypto.randomUUID(), jobId: target }, narrowPane: 'dashboard' as const,
            layout: item.fleet!.layout === 'chat' ? 'split' as const : item.fleet!.layout } : {}),
        },
        transcript: [...item.transcript, { ...makeMessage('assistant', message, response.source), id: `assistant-${interaction.id}`, replyTiming: timing }],
      }));
      const operations = fleetOperations(view.query, query);
      if (operations.length) onCommit?.({
        interactionId: interaction.id, source: 'chat', fromSuggestion: request.fromSuggestion, operations,
      });
    } catch (cause) {
      if (isPending()) {
        const message = cause instanceof Error ? cause.message : 'Could not interpret this request.';
        updateChat(chatId, (item) => failed(clearPending(item, interaction.id), interaction, message));
      }
    } finally {
      setProgress(({ [chatId]: completed, ...active }) =>
        completed?.interactionId === interaction.id || !completed ? active : { ...active, [chatId]: completed });
    }
  }

  async function submit(chatId: string, request: SubmittedRequest, retry?: Interaction) {
    const current = latest.current.find((item) => item.id === chatId);
    if (!current || (request.source === 'chat' && current.pendingInteractionId)) return;
    if (current.fleet && request.source === 'chat') {
      await submitFleet(current, current.fleet, request, retry);
      return;
    }
    const interaction: Interaction = {
      id: retry?.id ?? crypto.randomUUID(),
      chatId,
      baseRevision: current.dashboardRevision,
      submittedRequest: request,
    };
    const chatRequest = request.source === 'chat';
    const opener = latestActive.current === chatId && document.activeElement instanceof HTMLElement
      ? document.activeElement : undefined;
    updateChat(chatId, (item) => ({
      ...item,
      ...(chatRequest && !retry ? {
        draft: '', fromSuggestion: undefined, transcript: [...item.transcript, makeMessage('user', request.text)],
      } : {}),
      pendingInteractionId: interaction.id,
      pendingInteraction: interaction,
      failure: undefined,
    }));

    if (chatRequest) {
      setProgress((active) => ({ ...active, [chatId]: { interactionId: interaction.id, phase: 'interpreting', text: '' } }));
    }
    try {
      const outcome = await resolveInteraction(interaction, current, (event) => {
        if (leavingPage.current || latest.current.find(item => item.id === chatId)?.pendingInteractionId !== interaction.id) return;
        setProgress((active) => {
          const item = active[chatId];
          if (item?.interactionId !== interaction.id) return active;
          return { ...active, [chatId]: 'phase' in event
            ? { ...item, phase: event.phase }
            : { ...item, text: item.text + event.text } };
        });
      });
      if (leavingPage.current) return;
      let commit: CommitNotice | undefined;
      updateChat(chatId, (item) => {
        const settled = clearPending(item, interaction.id);
        if (item.dashboardRevision !== interaction.baseRevision) {
          return failed(settled, interaction, 'The dashboard changed while this was running. Retry to apply it to the current view.');
        }
        if (item.pendingInteractionId !== interaction.id) return item;
        const transcript = chatRequest
          ? [...settled.transcript, {
            ...makeMessage('assistant', outcome.message, outcome.assistantSource),
            id: `assistant-${interaction.id}`,
            replyTiming: outcome.replyTiming,
          }]
          : settled.transcript;
        const rankedTripIds = outcome.kind === 'answer' ? outcome.rankedTripIds : undefined;
        if (outcome.kind !== 'commit') {
          return {
            ...settled, transcript, rankedTripIds,
            ...(outcome.kind === 'answer' && outcome.countFilters !== undefined
              ? { previousCountFilters: outcome.countFilters } : {}),
          };
        }
        commit = outcome.notice;
        if (outcome.view.selectedTripId !== item.dashboard?.selectedTripId) {
          if (opener) detailOpeners.current.set(chatId, opener);
          else detailOpeners.current.delete(chatId);
        }
        return {
          ...settled, transcript, rankedTripIds, dashboardRevision: item.dashboardRevision + 1,
          dashboard: {
            ...outcome.view,
            layout: item.dashboard?.layout ?? outcome.view.layout,
            narrowPane: item.dashboard?.narrowPane ?? outcome.view.narrowPane,
          },
        };
      });
      if (commit) onCommit?.(commit);
    } catch (error) {
      if (leavingPage.current) return;
      const message = error instanceof Error ? error.message : 'The dashboard could not be updated. Try again.';
      updateChat(chatId, (item) => item.pendingInteractionId === interaction.id
        ? failed(clearPending(item, interaction.id), interaction, message) : item);
    } finally {
      if (chatRequest && !leavingPage.current) {
        setProgress(({ [chatId]: completed, ...active }) =>
          completed?.interactionId === interaction.id || !completed ? active : { ...active, [chatId]: completed });
      }
    }
  }

  function editView(patch: Partial<Pick<DashboardView, 'layout' | 'narrowPane'>>) {
    updateChat(chat.id, (item) => item.dashboard
      ? { ...item, dashboard: { ...item.dashboard, ...patch } }
      : item.fleet ? { ...item, fleet: { ...item.fleet, ...patch } } : item);
  }

  function closeDetails() {
    const origin = chat.id;
    const opener = detailOpeners.current.get(origin);
    detailOpeners.current.delete(origin);
    updateChat(origin, (item) => item.dashboard ? {
      ...item,
      dashboardRevision: item.dashboardRevision + 1,
      dashboard: {
        ...item.dashboard,
        lastOpenedTripId: item.dashboard.tripDetail?.trip.id ?? item.dashboard.lastOpenedTripId,
        selectedTripId: null,
        tripDetail: undefined,
      },
    } : item);
    requestAnimationFrame(() => {
      if (latestActive.current !== origin) return;
      if (opener?.isConnected && !opener.matches(':disabled') && opener.getClientRects().length) {
        opener.focus();
        return;
      }
      const table = document.getElementById('trip-table-heading');
      if (table?.getClientRects().length) table.focus();
      else document.getElementById('message')?.focus();
    });
  }

  const issue = chat.failure;
  const attachError = activeFleet ? undefined : attachErrors[chat.id];
  const showDashboard = Boolean((chat.dashboard || activeFleet) && !picker);
  const detail = !picker ? chat.dashboard?.tripDetail : undefined;
  const layout = showDashboard ? (chat.dashboard?.layout ?? activeFleet?.layout) : 'split';
  const narrowChat = (chat.dashboard?.narrowPane ?? activeFleet?.narrowPane) === 'chat';
  const chatProgress = chat.pendingInteraction?.submittedRequest.source === 'chat' ? progress[chat.id] : undefined;
  const visibleTranscript = chatProgress?.text.trim() && chat.pendingInteractionId
    ? [...chat.transcript, { id: `assistant-${chat.pendingInteractionId}`, role: 'assistant' as const, text: chatProgress.text }]
    : chat.transcript;

  return <div className="app" ref={viewportRoot}>
    <header className="app-header">
      <a href="/" className="app-name">Dashboard assistant</a>
      <ChatList chats={chats} activeId={activeId} switchChat={switchChat} />
      <button type="button" onClick={() => {
        const item = newChat(latest.current.length);
        replaceChats([...latest.current, item]);
        switchChat(item.id);
      }}>+ New chat</button>
    </header>
    <main className={`workspace ${showDashboard ? 'attached' : ''} layout-${layout} ${showDashboard && !narrowChat ? 'narrow-dashboard' : ''} ${detail ? 'has-trip-details' : ''} ${issue || attachError ? 'has-feedback' : ''}`}>
      {(issue || attachError) && <div className="feedback" role="alert">
        <span>{issue?.message ?? attachError}</span>
        {issue && <button type="button" onClick={() => void submit(chat.id, issue.interaction.submittedRequest, issue.interaction)}>Retry</button>}
      </div>}
      <section className="chat-pane" aria-label={chat.title}>
        <div className="panel-heading"><h1>{chat.title}</h1>
          <div className="chat-controls">
            {showDashboard && <button type="button" className="wide-control"
              onClick={() => editView({ layout: layout === 'chat' ? 'split' : 'chat' })}>
              {layout === 'chat' ? 'Split view' : 'Expand chat'}
            </button>}
            {showDashboard && narrowChat && <button type="button" className="narrow-control"
              onClick={() => editView({ narrowPane: 'dashboard' })}>Show dashboard</button>}
            <button type="button" className={chat.dashboard && narrowChat && !picker ? 'wide-control' : undefined}
              aria-expanded={picker} onClick={() => setPicker(!picker)}>Dashboards</button>
          </div>
        </div>
        <AssistantRuntime key={chat.id} messages={visibleTranscript} pending={Boolean(chat.pendingInteractionId)}
          onSend={(text) => submit(chat.id, { source: 'chat', text, fromSuggestion: chat.fromSuggestion })}>
          <Transcript />
          {chatProgress && (chatProgress.phase === 'syncing' || !chatProgress.text.trim())
            && <div className="busy muted" role="status">
              <span className="busy-spinner" aria-hidden="true" />
              {chatProgress.phase === 'syncing' ? 'Syncing dashboard…' : 'Interpreting your request…'}
            </div>}
          <Composer draft={chat.draft} view={chat.dashboard} fleet={activeFleet} pending={Boolean(chat.pendingInteractionId)}
            setDraft={(draft, fromSuggestion) => updateChat(chat.id, (item) => ({
              ...item, draft, fromSuggestion: draft.trim() ? fromSuggestion ?? item.fromSuggestion : undefined,
            }))} />
        </AssistantRuntime>
      </section>
      {picker && <DashboardPicker attached={chat.dashboard?.templateId ?? activeFleet?.query.templateId}
        onChoose={(id) => void attach(id)} onClose={() => setPicker(false)} />}
      {showDashboard && chat.dashboard && <DashboardPanel key={chat.id} view={chat.dashboard} browse={() => setPicker(true)}
        showChat={() => editView({ narrowPane: 'chat' })}
        toggleLayout={() => editView({ layout: layout === 'dashboard' ? 'split' : 'dashboard' })}
        obscured={Boolean(detail)}
        apply={(action) => void submit(chat.id, { source: 'ui', actions: [action] })} />}
      {showDashboard && activeFleet && <MaintenanceDashboard key={`${chat.id}-${activeFleet.query.shopId}`} snapshot={activeFleet.snapshot} requestedDetail={activeFleet.requestedDetail}
        clearDetail={() => updateChat(chat.id, (item) => item.fleet
          ? { ...item, fleet: { ...item.fleet, requestedDetail: undefined } } : item)}
        showChat={() => editView({ narrowPane: 'chat' })} expanded={layout === 'dashboard'}
        toggleLayout={() => editView({ layout: layout === 'dashboard' ? 'split' : 'dashboard' })}
        failed={Boolean(attachErrors[chat.id])} onPage={(page) => void readFleet(chat.id, activeFleet, { ...activeFleet.query, page })}
        onQuery={(changes) => void readFleet(chat.id, activeFleet, { ...activeFleet.query, ...changes, page: 1 })}
        onRetry={() => void readFleet(chat.id, activeFleet, activeFleet.query)}
        onUndo={activeFleet.undoQuery ? () => void readFleet(chat.id, activeFleet, activeFleet.undoQuery!, true) : undefined}
        onShop={(shopId) => void readFleet(chat.id, activeFleet, { ...activeFleet.query, shopId, page: 1, filters: {}, sort: undefined })} /> }
      {detail && <TripDetails key={`details-${chat.id}`} detail={detail} close={closeDetails} />}
    </main>
  </div>;
}

function clearPending(item: ChatSession, id: string): ChatSession {
  return item.pendingInteractionId === id
    ? { ...item, pendingInteractionId: undefined, pendingInteraction: undefined }
    : item;
}

function failed(chat: ChatSession, interaction: Interaction, message: string): ChatSession {
  return { ...chat, failure: { interaction, message } };
}
