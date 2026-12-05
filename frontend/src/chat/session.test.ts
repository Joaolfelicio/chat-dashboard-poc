import { describe, expect, it } from 'vitest';
import type { DashboardResult } from '../api/contracts';
import { type Interaction } from './interactions';
import { newChat, startingView } from './session';
import { persistWorkspace, restoreWorkspace } from './sessionStorage';

function tab() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

const result: DashboardResult = {
  metrics: { matchingTrips: 0, activeStations: 0, weekendShare: null, averageDurationMinutes: null },
  charts: { weekly: [], station: [], dayOfWeek: [], duration: [], bikeType: [] },
  table: { page: 1, pageSize: 8, pageCount: 1, rows: [] },
};

describe('tab-scoped workspace', () => {
  it('restores each chat, the active chat, layout, draft and attribution', () => {
    const first = newChat(0);
    const second = {
      ...newChat(1),
      dashboard: { ...startingView(result), layout: 'dashboard' as const },
      draft: 'Switch to bars please',
      fromSuggestion: true,
    };
    const storage = tab();
    const state = { chats: [first, second], activeId: second.id };
    expect(persistWorkspace(storage, state)).toBe(true);
    expect(restoreWorkspace(storage)).toEqual(state);
    expect(restoreWorkspace(tab()).activeId).not.toBe(second.id);
  });

  it('marks pending work interrupted with the original ID and source', () => {
    const storage = tab();
    const chat = newChat(0);
    const interaction: Interaction = {
      id: 'original', chatId: chat.id, baseRevision: 4,
      submittedRequest: { source: 'chat', text: 'Next page', fromSuggestion: true },
    };
    chat.pendingInteractionId = interaction.id;
    chat.pendingInteraction = interaction;
    chat.dashboardRevision = 4;
    persistWorkspace(storage, { chats: [chat], activeId: chat.id });
    const [restored] = restoreWorkspace(storage).chats;
    expect(restored.pendingInteraction).toBeUndefined();
    expect(restored.pendingInteractionId).toBeUndefined();
    expect(restored.failure?.interaction).toEqual(interaction);
    expect(restored.dashboardRevision).toBe(4);
  });
});
