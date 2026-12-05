import { useRef, useState } from 'react';
import { loadDashboard } from '../api/client';
import { DashboardPanel } from '../dashboard/DashboardPanel';
import { TripDetails } from '../dashboard/TripDetails';
import { DashboardPicker } from '../dashboard/DashboardPicker';
import { bikeShare } from '../dashboard/templates';
import { AssistantRuntime, Transcript } from './AssistantRuntime';
import { Composer } from './Composer';
import { type CommitNotice, type Interaction, type SubmittedRequest, resolveInteraction } from './interactions';
import { type ChatSession, makeMessage, newChat, startingView } from './session';

export function Workspace({ onCommit }: { onCommit?: (notice: CommitNotice) => void }) {
  const [chats, setChats] = useState(() => [newChat(0)]);
  const [activeId, setActiveId] = useState(chats[0].id);
  const [picker, setPicker] = useState(false);
  const [narrowChat, setNarrowChat] = useState(false);
  const [loadingIds, setLoadingIds] = useState<string[]>([]);
  const [attachErrors, setAttachErrors] = useState<Record<string, string>>({});
  const latest = useRef(chats);
  const detailOpeners = useRef(new Map<string, HTMLElement>());
  const latestActive = useRef(activeId);
  const chat = chats.find(({ id }) => id === activeId) ?? chats[0];

  function replaceChats(next: ChatSession[]) {
    latest.current = next;
    setChats(next);
  }

  function updateChat(id: string, edit: (chat: ChatSession) => ChatSession) {
    replaceChats(latest.current.map((item) => item.id === id ? edit(item) : item));
  }

  function switchChat(id: string) {
    latestActive.current = id;
    setActiveId(id);
    setPicker(false);
    setNarrowChat(false);
  }

  async function attach() {
    if (chat.dashboard) {
      setPicker(false);
      setNarrowChat(false);
      return;
    }
    if (loadingIds.includes(chat.id)) return;
    const origin = chat.id;
    setLoadingIds((ids) => [...ids, origin]);
    setAttachErrors((errors) => ({ ...errors, [origin]: '' }));
    try {
      const snapshot = await loadDashboard(bikeShare.startingView);
      updateChat(origin, (item) => ({ ...item, dashboard: startingView(snapshot), dashboardRevision: item.dashboardRevision + 1 }));
      if (latestActive.current === origin) {
        setPicker(false);
        setNarrowChat(false);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not attach this dashboard.';
      setAttachErrors((errors) => ({ ...errors, [origin]: message }));
    } finally {
      setLoadingIds((ids) => ids.filter((id) => id !== origin));
    }
  }

  async function submit(chatId: string, request: SubmittedRequest, retry?: Interaction) {
    const current = latest.current.find((item) => item.id === chatId);
    if (!current) return;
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

    try {
      const outcome = await resolveInteraction(interaction, current);
      let commit: CommitNotice | undefined;
      updateChat(chatId, (item) => {
        const settled = clearPending(item, interaction.id);
        if (item.dashboardRevision !== interaction.baseRevision) {
          return failed(settled, interaction, 'The dashboard changed while this was running. Retry to apply it to the current view.');
        }
        const transcript = chatRequest
          ? [...settled.transcript, makeMessage('assistant', outcome.message)]
          : settled.transcript;
        if (outcome.kind !== 'commit') return { ...settled, transcript };
        commit = outcome.notice;
        if (outcome.view.selectedTripId !== item.dashboard?.selectedTripId) {
          if (opener) detailOpeners.current.set(chatId, opener);
          else detailOpeners.current.delete(chatId);
        }
        return {
          ...settled, transcript, dashboardRevision: item.dashboardRevision + 1,
          dashboard: { ...outcome.view, layout: item.dashboard?.layout ?? outcome.view.layout },
        };
      });
      if (commit) onCommit?.(commit);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The dashboard could not be updated. Try again.';
      updateChat(chatId, (item) => failed(clearPending(item, interaction.id), interaction, message));
    }
  }

  function closeDetails() {
    const origin = chat.id;
    const opener = detailOpeners.current.get(origin);
    detailOpeners.current.delete(origin);
    updateChat(origin, (item) => item.dashboard ? {
      ...item,
      dashboardRevision: item.dashboardRevision + 1,
      dashboard: { ...item.dashboard, selectedTripId: null, tripDetail: undefined },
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
  const attachError = attachErrors[chat.id];
  const showDashboard = Boolean(chat.dashboard && !picker);
  const detail = !picker ? chat.dashboard?.tripDetail : undefined;
  return <div className="app">
    <header className="app-header">
      <a href="/" className="app-name">Bike-share workspace</a>
      <nav aria-label="Chats">
        {chats.map((item) => <button key={item.id} type="button" aria-current={item.id === activeId ? 'page' : undefined}
          onClick={() => switchChat(item.id)}>{item.title}</button>)}
      </nav>
      <button type="button" onClick={() => {
        const item = newChat(latest.current.length);
        replaceChats([...latest.current, item]);
        switchChat(item.id);
      }}>+ New chat</button>
    </header>
    <main className={`workspace ${showDashboard ? 'attached' : ''} ${showDashboard && !narrowChat ? 'narrow-dashboard' : ''} ${detail ? 'has-trip-details' : ''} ${issue || attachError ? 'has-feedback' : ''}`}>
      {(issue || attachError) && <div className="feedback" role="alert">
        <span>{issue?.message ?? attachError}</span>
        {issue && <button type="button" onClick={() => void submit(chat.id, issue.interaction.submittedRequest, issue.interaction)}>Retry</button>}
      </div>}
      <section className="chat-pane" aria-label={chat.title}>
        <div className="panel-heading"><h1>{chat.title}</h1>
          <button type="button" aria-expanded={picker} onClick={() => {
            if (chat.dashboard && narrowChat) setNarrowChat(false);
            else setPicker(!picker);
          }}>{chat.dashboard && narrowChat ? 'Show dashboard' : 'Dashboards'}</button>
        </div>
        <AssistantRuntime key={chat.id} messages={chat.transcript} pending={Boolean(chat.pendingInteractionId)}
          onSend={(text) => submit(chat.id, { source: 'chat', text, fromSuggestion: chat.fromSuggestion })}>
          <Transcript />
          {chat.pendingInteraction?.submittedRequest.source === 'chat'
            && <div className="busy muted" role="status">Checking your request…</div>}
          <Composer draft={chat.draft} view={chat.dashboard} pending={Boolean(chat.pendingInteractionId)}
            setDraft={(draft, fromSuggestion) => updateChat(chat.id, (item) => ({
              ...item, draft, fromSuggestion: draft.trim() ? fromSuggestion ?? item.fromSuggestion : undefined,
            }))} />
        </AssistantRuntime>
      </section>
      {picker && <DashboardPicker attached={Boolean(chat.dashboard)} onChoose={() => void attach()} onClose={() => setPicker(false)} />}
      {showDashboard && chat.dashboard && <DashboardPanel key={chat.id} view={chat.dashboard} browse={() => setPicker(true)}
        showChat={() => setNarrowChat(true)} apply={(action) => void submit(chat.id, { source: 'ui', actions: [action] })} />}
      {detail && <TripDetails key={`details-${chat.id}`} detail={detail} close={closeDetails} />}
    </main>
  </div>;
}

export function clearPending(item: ChatSession, id: string): ChatSession {
  return item.pendingInteractionId === id
    ? { ...item, pendingInteractionId: undefined, pendingInteraction: undefined }
    : item;
}

function failed(chat: ChatSession, interaction: Interaction, message: string): ChatSession {
  return { ...chat, failure: { interaction, message } };
}
