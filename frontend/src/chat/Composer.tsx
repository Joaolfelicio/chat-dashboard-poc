import { useAui } from '@assistant-ui/react';
import { useRef } from 'react';
import type { DashboardView } from './session';
import { Suggestions } from './Suggestions';

export function Composer({ draft, setDraft, view, pending }: {
  draft: string; setDraft: (text: string, fromSuggestion?: boolean) => void;
  view?: DashboardView; pending: boolean;
}) {
  const api = useAui();
  const composer = useRef<HTMLTextAreaElement>(null);
  function submit() {
    const text = draft.trim();
    if (text && !pending) {
      api.thread().append({ role: 'user', content: [{ type: 'text', text }] });
    }
  }

  return <div className="composer-area">
    <Suggestions view={view} draftPrompt={(prompt) => {
      setDraft(prompt, true);
      composer.current?.focus();
    }} />
    <form className="composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <label className="visually-hidden" htmlFor="message">Message</label>
      <textarea ref={composer} id="message" value={draft} rows={2} maxLength={2000}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={view ? 'Ask about this dashboard…' : 'Type a message…'} />
      <button type="submit" className="primary" disabled={pending || !draft.trim()}>Send</button>
    </form>
  </div>;
}
