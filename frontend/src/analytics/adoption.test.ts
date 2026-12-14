import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { AdoptionEvent } from '../api/contracts';
import { fleetOperations, startFleet } from '../chat/fleetState';
import type { CommitNotice } from '../chat/interactions';
import { createAdoptionQueue } from './adoption';

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

function notice(id = 'test-interaction'): CommitNotice {
  return {
    interaction: {
      id, chatId: 'test-chat', baseRevision: 1,
      submittedRequest: { source: 'chat', text: 'Private search text', fromSuggestion: true },
    },
    actionKinds: ['set_filters', 'set_filters', 'set_page'],
  };
}

const temporary = () => new ApiError(503, 'unavailable', 'Please retry');

describe('tab adoption queue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('emits metadata once, including the original ID and suggestion source', async () => {
    const transmit = vi.fn(async (_event: AdoptionEvent) => {});
    const queue = createAdoptionQueue(storage(), transmit);
    queue.enqueue(notice());
    queue.enqueue(notice());
    await vi.runAllTimersAsync();
    expect(transmit).toHaveBeenCalledTimes(1);
    expect(transmit.mock.calls[0][0]).toMatchObject({
      interactionId: 'test-interaction', source: 'chat', fromSuggestion: true,
      actionKinds: ['set_filters', 'set_page'],
    });
    expect(JSON.stringify(transmit.mock.calls[0][0])).not.toContain('Private search text');
    queue.dispose();
  });

  it('records only the approved field metadata for a committed Fleet change', async () => {
    const transmit = vi.fn(async (_event: AdoptionEvent) => {});
    const queue = createAdoptionQueue(storage(), transmit);
    const previous = startFleet().query;
    const current = {
      ...previous, filters: {
        assignee: { scope: 'any', personIds: ['private-person-marker'] },
        title: { operator: 'contains', value: 'private-search-marker' },
      },
      sort: { field: 'dueDate', direction: 'descending' as const },
    };
    const operations = fleetOperations(previous, current);
    expect(fleetOperations(current, current)).toEqual([]);
    const committed = { interactionId: 'fleet-event', source: 'ui' as const, operations };
    queue.enqueue(committed);
    queue.enqueue(committed);
    await vi.runAllTimersAsync();
    expect(transmit).toHaveBeenCalledTimes(1);
    const recorded = transmit.mock.calls[0][0];
    expect(recorded).toMatchObject({
      templateId: 'fleet-maintenance', source: 'ui',
      operations: [
        { kind: 'set_filters', field: 'assignee', mode: 'equals' },
        { kind: 'set_filters', field: 'title', mode: 'contains' },
        { kind: 'set_sort', field: 'dueDate', mode: 'descending' },
      ],
    });
    expect(JSON.stringify(recorded)).not.toContain('private-');
    queue.dispose();
  });

  it('bounds temporary delivery attempts and reuses identical metadata after reload', async () => {
    const tab = storage();
    const transmit = vi.fn(async (_event: AdoptionEvent) => { throw temporary(); });
    const queue = createAdoptionQueue(tab, transmit);
    queue.enqueue(notice());
    await vi.runAllTimersAsync();
    expect(transmit).toHaveBeenCalledTimes(4);
    const event = transmit.mock.calls[0][0];
    expect(transmit.mock.calls.every(([attempt]) => JSON.stringify(attempt) === JSON.stringify(event))).toBe(true);
    queue.dispose();

    const online = vi.fn(async (_event: AdoptionEvent) => {});
    const restored = createAdoptionQueue(tab, online);
    restored.resume();
    await vi.runAllTimersAsync();
    expect(online).toHaveBeenCalledExactlyOnceWith(event);
    restored.dispose();
  });

  it('drops a permanently rejected event and retains its deduplication', async () => {
    const send = vi.fn(async () => { throw new ApiError(422, 'invalid_input', 'Rejected'); });
    const queue = createAdoptionQueue(storage(), send);
    queue.enqueue(notice());
    await vi.runAllTimersAsync();
    queue.resume();
    queue.enqueue(notice());
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    queue.dispose();
  });
});
