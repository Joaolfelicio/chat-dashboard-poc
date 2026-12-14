import { useAui } from '@assistant-ui/react';
import { useRef } from 'react';
import type { FleetView } from './fleetState';
import type { DashboardView } from './session';
import { Suggestions } from './Suggestions';

export function Composer({ draft, setDraft, view, fleet, pending }: {
  draft: string; setDraft: (text: string, fromSuggestion?: boolean) => void;
  view?: DashboardView; fleet?: FleetView; pending: boolean;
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
    <Suggestions view={view} fleet={fleet} draftPrompt={(prompt) => {
      setDraft(prompt, true);
      composer.current?.focus();
    }} />
    <form className="composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <label className="visually-hidden" htmlFor="message">Message</label>
      <textarea ref={composer} id="message" value={draft} rows={2} maxLength={fleet ? 1500 : 2000}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={view || fleet ? 'Ask about this dashboard…' : 'Type a message…'} />
      <button type="submit" className="primary" disabled={pending || !draft.trim()}>Send</button>
    </form>
  </div>;
}
