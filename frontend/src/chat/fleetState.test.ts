import { expect, test } from 'vitest';
import { newChat } from './session';
import { persistWorkspace, restoreWorkspace } from './sessionStorage';
import { startFleet } from './fleetState';

test('Fleet persistence retains only its view preferences', () => {
  const values = new Map<string, string>();
  const storage = {
    setItem: (k: string, v: string) => { values.set(k, v); },
    getItem: (k: string) => values.get(k) ?? null,
  };
  const fleet = {
    ...newChat(0), fleet: startFleet(), draft: 'RAW_DRAFT',
    transcript: [{ id: 'message-1', role: 'user' as const, text: 'RAW_PROMPT' }],
  };
  const bike = { ...newChat(1), draft: 'Other chat draft' };
  persistWorkspace(storage, { chats: [fleet, bike], activeId: fleet.id });
  expect([...values.values()].join()).not.toMatch(/RAW_DRAFT|RAW_PROMPT/);
  const restored = restoreWorkspace(storage);
  expect(restored.chats[0].fleet?.query.shopId).toBe('shop-north');
  expect(restored.chats[0].fleet?.snapshot).toBeUndefined();
  expect(restored.chats[1].draft).toBe('Other chat draft');
});
