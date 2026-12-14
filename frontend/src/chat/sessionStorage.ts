import { newChat, type ChatSession } from './session';
import { fleetPreferences } from './fleetState';

const key = 'bike-share.workspace.v1';

interface WorkspaceSession {
  chats: ChatSession[];
  activeId: string;
}

export function restoreWorkspace(storage: Pick<Storage, 'getItem'>): WorkspaceSession {
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const saved: WorkspaceSession = JSON.parse(raw);
      if (saved && Array.isArray(saved.chats) && saved.chats.length > 0
          && saved.chats.every((chat) => chat && typeof chat.id === 'string'
            && Array.isArray(chat.transcript) && typeof chat.draft === 'string'
            && Number.isSafeInteger(chat.dashboardRevision))) {
        const chats = saved.chats.map(interruptPending);
        const activeId = chats.some((chat) => chat.id === saved.activeId) ? saved.activeId : chats[0].id;
        return { chats, activeId };
      }
    }
  } catch {
    // A corrupt or unavailable tab store should still let the user start a chat.
  }
  const first = newChat(0);
  return { chats: [first], activeId: first.id };
}

function interruptPending(chat: ChatSession): ChatSession {
  if (!chat.pendingInteraction) return chat;
  return {
    ...chat,
    pendingInteraction: undefined,
    pendingInteractionId: undefined,
    failure: {
      interaction: chat.pendingInteraction,
      message: 'This request was interrupted when the tab reloaded. Retry to apply it to the current view.',
    },
  };
}

export function persistWorkspace(storage: Pick<Storage, 'setItem'>, workspace: WorkspaceSession): void {
  try {
    const chats = workspace.chats.map(chat => chat.fleet ? {
      id: chat.id, title: chat.title, dashboardRevision: chat.dashboardRevision,
      draft: '', transcript: [], fleet: fleetPreferences(chat.fleet),
    } : chat);
    storage.setItem(key, JSON.stringify({ ...workspace, chats }));
  } catch {
    // Keep the current tab usable when storage is unavailable.
  }
}
