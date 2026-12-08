import { conversations } from './conversation-cases.mjs';

const patch = values => ({ kind: 'patch', patch: values });
const chart = mode => ({ kind: 'chart', mode });
const read = overrides => ({
  type: 'read_only', query: {
    operation: 'count', scope: 'current_view',
    overrides: Object.entries(overrides).map(([field, value]) => ({ kind: 'set_filter', field, value })),
  },
});

export const replay = conversations.map(chat => ({
  ...chat,
  turns: chat.id === 'route-shorthand'
    ? chat.turns.map((turn, index) => index === 3 ? { ...turn, intent: read({ station: 'market' }) } : turn)
    : chat.turns,
}));

export const heldOut = [
  { id: 'literal-compound', turns: [
    { text: 'table search “clear every filter”, thats the exact phrase', steps: [patch({ text: 'clear every filter' })] },
    { text: 'find “Monday,” then switch to bars', steps: [patch({ text: 'Monday,' }), chart('bar')] },
    { text: "actually search 'line chart' as written", steps: [patch({ text: 'line chart' })] },
  ] },
  { id: 'read-then-edit', initial: { filters: { station: 'union', dayOfWeek: 'friday' } }, turns: [
    { text: 'how many of these left from Market instead? keep my view', intent: read({ station: 'market' }) },
    { text: 'just show departures from Market now', steps: [patch({ station: 'market' })] },
    { text: 'how many if i were at Lakeside?', intent: read({ station: 'lakeside' }) },
  ] },
  { id: 'counts-and-corrections', initial: { filters: { station: 'central', dayOfWeek: 'monday' } }, turns: [
    { text: 'how many rides total across all trips, ignore my filters for the count', intent: {
      type: 'read_only', query: { operation: 'count', scope: 'all_trips', overrides: [] },
    } },
    { text: 'keep Central, make it wednsday', steps: [patch({ dayOfWeek: 'wednesday' })] },
    { text: 'how many now?', intent: read({}) },
  ] },
  { id: 'unknown-then-resolved', initial: { filters: { station: 'lakeside' } }, turns: [
    { text: 'pickup at that dock near my gym and at least half an hour', outcome: 'clarify' },
    { text: 'i meant Union. keep the 30 min minimum', steps: [patch({ station: 'union', minDurationMinutes: 30 })] },
    { text: 'how many match? only asking', intent: read({}) },
  ] },
];
