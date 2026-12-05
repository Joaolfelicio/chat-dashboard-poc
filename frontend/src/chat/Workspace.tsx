import { useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { loadDashboard } from '../api/client';
import { DashboardPanel } from '../dashboard/DashboardPanel';
import { DashboardPicker } from '../dashboard/DashboardPicker';
import { bikeShare } from '../dashboard/templates';
import { AssistantRuntime, Transcript } from './AssistantRuntime';
import { type ChatSession, makeMessage, newChat, startingView } from './session';

function Composer({ draft, setDraft, hasDashboard }: {
  draft: string; setDraft: (text: string) => void; hasDashboard: boolean;
}) {
  const api = useAui();
  return <form className="composer" onSubmit={(event) => {
    event.preventDefault();
    const text = draft.trim();
    if (text) api.thread().append({ role: 'user', content: [{ type: 'text', text }] });
  }}>
    <label className="visually-hidden" htmlFor="message">Message</label>
    <textarea id="message" value={draft} rows={2} maxLength={2000} onChange={(event) => setDraft(event.target.value)}
      placeholder={hasDashboard ? 'Ask about this dashboard…' : 'Type a message…'} />
    <button type="submit" className="primary" disabled={!draft.trim()}>Send</button>
  </form>;
}

export function Workspace() {
  const [chats, setChats] = useState(() => [newChat(0)]);
  const [activeId, setActiveId] = useState(chats[0].id);
  const [picker, setPicker] = useState(false);
  const [narrowChat, setNarrowChat] = useState(false);
  const [loadingId, setLoadingId] = useState<string>();
  const [error, setError] = useState<string>();
  const chat = chats.find(({ id }) => id === activeId) ?? chats[0];
  const updateChat = (id: string, edit: (chat: ChatSession) => ChatSession) =>
    setChats((existing) => existing.map((item) => item.id === id ? edit(item) : item));

  function switchChat(id: string) {
    setActiveId(id);
    setPicker(false);
    setNarrowChat(false);
    setError(undefined);
  }

  async function attach() {
    if (chat.dashboard) {
      setPicker(false);
      setNarrowChat(false);
      return;
    }
    if (loadingId === chat.id) return;
    setLoadingId(chat.id);
    setError(undefined);
    try {
      const snapshot = await loadDashboard(bikeShare.startingView);
      updateChat(chat.id, (item) => ({ ...item, dashboard: startingView(snapshot) }));
      setPicker(false);
      setNarrowChat(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not attach this dashboard.');
    } finally {
      setLoadingId(undefined);
    }
  }

  const showDashboard = Boolean(chat.dashboard && !picker);
  return <div className="app">
    <header className="app-header">
      <a href="/" className="app-name">Bike-share workspace</a>
      <nav aria-label="Chats">
        {chats.map((item) => <button key={item.id} type="button" aria-current={item.id === activeId ? 'page' : undefined}
          onClick={() => switchChat(item.id)}>{item.title}</button>)}
      </nav>
      <button type="button" onClick={() => {
        const item = newChat(chats.length);
        setChats((existing) => [...existing, item]);
        switchChat(item.id);
      }}>+ New chat</button>
    </header>
    <main className={`workspace ${showDashboard ? 'attached' : ''} ${showDashboard && !narrowChat ? 'narrow-dashboard' : ''}`}>
      <section className="chat-pane" aria-label={chat.title}>
        <div className="panel-heading"><h1>{chat.title}</h1>
          <button type="button" aria-expanded={picker} onClick={() => {
            if (chat.dashboard && narrowChat) setNarrowChat(false);
            else setPicker(!picker);
          }}>{chat.dashboard && narrowChat ? 'Show dashboard' : 'Dashboards'}</button>
        </div>
        <AssistantRuntime key={chat.id} messages={chat.transcript} pending={false} onSend={async (text) =>
          updateChat(chat.id, (item) => ({
            ...item, draft: '', transcript: [...item.transcript, makeMessage('user', text),
              makeMessage('assistant', item.dashboard ? 'Ask about the bike-share dashboard.' : 'Open Dashboards to attach the bike-share dashboard.')],
          }))}>
          <Transcript />
          <Composer draft={chat.draft} setDraft={(draft) => updateChat(chat.id, (item) => ({ ...item, draft }))}
            hasDashboard={Boolean(chat.dashboard)} />
        </AssistantRuntime>
      </section>
      {picker && <DashboardPicker attached={Boolean(chat.dashboard)} onChoose={() => void attach()} onClose={() => setPicker(false)} />}
      {error && <p className="feedback" role="alert">{error}</p>}
      {showDashboard && chat.dashboard && <DashboardPanel view={chat.dashboard} browse={() => setPicker(true)}
        showChat={() => setNarrowChat(true)} />}
    </main>
  </div>;
}
