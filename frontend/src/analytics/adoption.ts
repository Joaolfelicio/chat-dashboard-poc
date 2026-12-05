import { ApiError, recordAdoption } from '../api/client';
import { templateId, type AdoptionEvent } from '../api/contracts';
import type { CommitNotice } from '../chat/interactions';

const storageKey = 'bike-share.adoption.v1';
const retryDelays = [200, 600, 1400];

type TabStorage = Pick<Storage, 'getItem' | 'setItem'>;
type Deliver = (event: AdoptionEvent) => Promise<void>;

interface SavedEvents {
  sessionId: string;
  pending: AdoptionEvent[];
}

function read(storage: TabStorage): SavedEvents {
  try {
    const json = storage.getItem(storageKey);
    if (json) {
      const saved: SavedEvents = JSON.parse(json);
      if (typeof saved?.sessionId === 'string' && Array.isArray(saved.pending)) return saved;
    }
  } catch {
    // Continue in memory if browser storage is unavailable.
  }
  return { sessionId: crypto.randomUUID(), pending: [] };
}

export function createAdoptionQueue(storage: TabStorage, deliver: Deliver = recordAdoption) {
  const saved = read(storage);
  const pending = new Map(saved.pending.map((event) => [event.interactionId, event]));
  const seen = new Set(pending.keys());
  const inFlight = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let disposed = false;

  function save() {
    try {
      storage.setItem(storageKey, JSON.stringify({ sessionId: saved.sessionId, pending: [...pending.values()] }));
    } catch {
      // Delivery can still succeed in this tab.
    }
  }

  async function attempt(event: AdoptionEvent, retryIndex: number) {
    const id = event.interactionId;
    if (disposed || inFlight.has(id) || !pending.has(id)) return;
    inFlight.add(id);
    try {
      await deliver(event);
      if (disposed) return;
      pending.delete(id);
      save();
    } catch (error) {
      if (disposed) return;
      if (error instanceof ApiError && !error.temporary) {
        pending.delete(id);
        save();
        console.warn('An adoption event was rejected permanently.');
      } else if (retryIndex < retryDelays.length) {
        timers.set(id, setTimeout(() => {
          timers.delete(id);
          void attempt(event, retryIndex + 1);
        }, retryDelays[retryIndex]));
      }
    } finally {
      inFlight.delete(id);
    }
  }

  return {
    enqueue({ interaction, actionKinds }: CommitNotice) {
      if (disposed || seen.has(interaction.id)) return;
      const request = interaction.submittedRequest;
      const metadata = {
        interactionId: interaction.id,
        sessionId: saved.sessionId,
        occurredAt: new Date().toISOString(),
        templateId,
        actionKinds: [...new Set(actionKinds)],
      };
      const event: AdoptionEvent = request.source === 'chat'
        ? { ...metadata, source: 'chat', fromSuggestion: request.fromSuggestion }
        : { ...metadata, source: 'ui' };
      seen.add(interaction.id);
      pending.set(interaction.id, event);
      save();
      void attempt(event, 0);
    },
    resume() {
      for (const event of pending.values()) {
        if (!timers.has(event.interactionId)) void attempt(event, 0);
      }
    },
    dispose() {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
