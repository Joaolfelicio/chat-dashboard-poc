import { conversations } from './conversation-cases.mjs';

const patch = values => ({ kind: 'patch', patch: values });
const chart = mode => ({ kind: 'chart', mode });
const read = (overrides, scope = 'current_view') => ({
  type: 'read_only', query: {
    operation: 'count', scope,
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

const lookup = minutes => ({ kind: 'lookup', departure: 'union', arrival: 'market', minutes });
const next = { kind: 'page_offset', offset: 1 };

export const messyFollowUps = [
  { id: 'correct-open-trip', turns: [
    { text: 'only rides leavin unon', steps: [patch({ station: 'union' })] },
    { text: 'and end at markit', steps: [patch({ destinationStation: 'market' })] },
    { text: 'can u pull up the 15 min ride on that route?', steps: [lookup(15)] },
    { text: 'wait no the 12 min one', steps: [lookup(12)], critical: true },
  ] },
  { id: 'answer-without-moving', initial: { page: 2, trendMode: 'bar' }, turns: [
    { text: 'all the bikes that left Central', steps: [patch({ station: 'central' })] },
    { text: 'just tues pls', steps: [patch({ dayOfWeek: 'tuesday' })] },
    { text: 'leave this as is, how many if it was Fri instead?', intent: read({ dayOfWeek: 'friday' }) },
    { text: 'and what about if they STARTED in Market instead of Central? still tues', intent: read({ station: 'market' }), critical: true },
  ] },
  { id: 'only-change-the-search', turns: [
    { text: 'put the chart on bars for a sec', steps: [chart('bar')] },
    { text: 'actually back to line', steps: [chart('line')] },
    { text: 'table search “bars please” exactly', steps: [patch({ text: 'bars please' })] },
    { text: 'oops replace the search w/ “next page”', steps: [patch({ text: 'next page' })], critical: true },
  ] },
  { id: 'resolve-one-part', turns: [
    { text: 'at least 25 mins and starts at Central', steps: [patch({ station: 'central', minDurationMinutes: 25 })] },
    { text: 'oops pickup at the dock my team uses, and make it 40 min minimum', outcome: 'clarify' },
    { text: 'Union is the pickup, and yes 40+', steps: [patch({ station: 'union', minDurationMinutes: 40 })] },
    { text: 'wait pickup Market. only change the pickup', steps: [patch({ station: 'market' })], critical: true },
  ] },
  { id: 'resolve-after-partial-edit-guard', turns: [
    { text: 'only eletric ones', steps: [patch({ bikeType: 'e-bike' })] },
    { text: 'trips at least half an hr from the dock by my office', outcome: 'clarify' },
    { text: 'its Lakeside. keep the half hour min', steps: [patch({ station: 'lakeside', minDurationMinutes: 30 })] },
    { text: 'how many now? just askin', intent: read({}), critical: true },
  ] },
  { id: 'keep-sort-on-page', initial: { page: 3 }, turns: [
    { text: 'go shortest first and go to next pg', steps: [{ kind: 'sort', sort: 'duration_asc' }, next] },
    { text: 'another page pls', steps: [next] },
    { text: 'actually longest first, then next', steps: [{ kind: 'sort', sort: 'duration_desc' }, next] },
    { text: 'same sort, previous pg', steps: [{ kind: 'page_offset', offset: -1 }], critical: true },
  ] },
  { id: 'month-replace-keep-bike', turns: [
    { text: 'may 2026 and only electric bicycles', steps: [patch({ dateFrom: '2026-05-01', dateTo: '2026-05-31', bikeType: 'e-bike' })] },
    { text: 'sorry june, not may', steps: [patch({ dateFrom: '2026-06-01', dateTo: '2026-06-30' })] },
    { text: 'yea same e bike restriction', steps: [] },
    { text: 'take off the month, still elec', steps: [patch({ dateFrom: null, dateTo: null })], critical: true },
  ] },
  { id: 'clear-one-keep-the-route', turns: [
    { text: 'start market end union please', steps: [patch({ station: 'market', destinationStation: 'union' })] },
    { text: 'only over 20 min, i mean 20 or longer', steps: [patch({ minDurationMinutes: 20 })] },
    { text: 'actually min 45, same route', steps: [patch({ minDurationMinutes: 45 })] },
    { text: 'forget that minimum, leave market to union alone', steps: [patch({ minDurationMinutes: null })], critical: true },
  ] },
  { id: 'do-not-repeat-the-chart-command', turns: [
    { text: 'bars and only weekend rides', steps: [chart('bar'), patch({ dayType: 'weekend' })] },
    { text: 'nvm line chart, weekends stay', steps: [chart('line')] },
    { text: 'search value is “go back to bars”', steps: [patch({ text: 'go back to bars' })] },
    { text: 'clear just the search; no chart change', steps: [patch({ text: null })], critical: true },
  ] },
  { id: 'temporary-destination-override', turns: [
    { text: 'Lakeside pickups, Union dropoffs', steps: [patch({ station: 'lakeside', destinationStation: 'union' })] },
    { text: 'and at least 20m', steps: [patch({ minDurationMinutes: 20 })] },
    { text: 'quick q how many if dropoff was Market? leave dashboard', intent: read({ destinationStation: 'market' }) },
    { text: 'thanks. how many on the view we kept?', intent: read({}), critical: true },
  ] },
];

export const followUpHoldout = [
  { id: 'exact-ride-after-correction', initial: { filters: { station: 'union', destinationStation: 'market' } }, turns: [
    { text: 'lemme see that 15m ride on this route', steps: [lookup(15)] },
    { text: 'actually scratch that, the 18 min ride', steps: [lookup(18)] },
    { text: 'sorry meant twelve minutes', steps: [lookup(12)], critical: true },
  ] },
  { id: 'clarify-then-open', initial: { filters: { station: 'union', destinationStation: 'market' } }, turns: [
    { text: 'open the 12m one from here', steps: [lookup(12)] },
    { text: 'the one with id 459 pls', steps: [{ kind: 'trip', tripId: 459 }] },
    { text: 'actuallly #300 same route', steps: [{ kind: 'trip', tripId: 300 }], critical: true },
  ] },
  { id: 'page-relative-after-filter', initial: { page: 5 }, turns: [
    { text: 'gimme e bikes only then move ahead a page', steps: [patch({ bikeType: 'e-bike' }), next] },
    { text: 'shortest on top n go fwd one', steps: [{ kind: 'sort', sort: 'duration_asc' }, next] },
    { text: 'go back a pg same results', steps: [{ kind: 'page_offset', offset: -1 }], critical: true },
  ] },
  { id: 'copy-count-scope', initial: { trendMode: 'bar' }, turns: [
    { text: 'from rivrside, at least 20m', steps: [patch({ station: 'riverside', minDurationMinutes: 20 })] },
    { text: 'how many if we used Central pickup instead? just checking', intent: read({ station: 'central' }) },
    { text: 'ok my original view tho, how many there?', intent: read({}), critical: true },
  ] },
];

export const routingReplay = [
  ...messyFollowUps.filter(chat =>
    ['correct-open-trip', 'answer-without-moving', 'keep-sort-on-page'].includes(chat.id)),
  followUpHoldout.find(chat => chat.id === 'clarify-then-open'),
];

export const routingHoldout = [
  { id: 'station-count-contrast', initial: { filters: { station: 'market' } }, turns: [
    { text: 'fri only yeah', steps: [patch({ dayOfWeek: 'friday' })] },
    { text: 'hypothetically Central pickups instead, what would the count be?', intent: read({ station: 'central' }) },
    { text: 'leave my view. how many here again?', intent: read({}), critical: true },
  ] },
  { id: 'station-edit-contrast', initial: { filters: { station: 'market' } }, turns: [
    { text: 'fri only yeah', steps: [patch({ dayOfWeek: 'friday' })] },
    { text: 'Central pickups instead, put them in the view', steps: [patch({ station: 'central' })] },
    { text: 'leave my view. how many here again?', intent: read({}), critical: true },
  ] },
  { id: 'trip-duration-contrast', initial: { filters: { station: 'union', destinationStation: 'market' } }, turns: [
    { text: 'can u open the 15 min one here', steps: [lookup(15)] },
    { text: 'no, open the one that took twelve', steps: [lookup(12)] },
    { text: 'oh then use id 300', steps: [{ kind: 'trip', tripId: 300 }], critical: true },
  ] },
  { id: 'filter-duration-contrast', initial: { filters: { station: 'union', destinationStation: 'market' } }, turns: [
    { text: 'can u open the 15 min one here', steps: [lookup(15)] },
    { text: 'no, filter this view to twelve min and up', steps: [patch({ minDurationMinutes: 12 })] },
    { text: 'actually min half an hr, leave the trip open', steps: [patch({ minDurationMinutes: 30 })], critical: true },
  ] },
  { id: 'destination-read-contrast', initial: { filters: { station: 'lakeside', destinationStation: 'union' } }, turns: [
    { text: 'minimum 20 minutes pls', steps: [patch({ minDurationMinutes: 20 })] },
    { text: 'what if dropoff was Market, just need a count', intent: read({ destinationStation: 'market' }) },
    { text: 'actually for that count make it a half hour min', intent: read({ destinationStation: 'market', minDurationMinutes: 30 }), critical: true },
  ] },
  { id: 'destination-edit-contrast', initial: { filters: { station: 'lakeside', destinationStation: 'union' } }, turns: [
    { text: 'minimum 20 minutes pls', steps: [patch({ minDurationMinutes: 20 })] },
    { text: 'make dropoff Market on the dashboard pls', steps: [patch({ destinationStation: 'market' })] },
    { text: 'actually make it half an hour min', steps: [patch({ minDurationMinutes: 30 })], critical: true },
  ] },
];

const previousCount = overrides => read(overrides, 'previous_count');
const continueDestinationCount = routingHoldout.find(chat => chat.id === 'destination-read-contrast');
export const countContextReplay = routingHoldout.map(chat => chat === continueDestinationCount ? {
  ...chat,
  turns: chat.turns.map((turn, index) => index === 2 ? {
    ...turn, intent: previousCount({ minDurationMinutes: 30 }),
  } : turn),
} : chat);

export const countContextHoldout = [
  { id: 'clear-temporary-minimum', initial: { filters: { station: 'market', destinationStation: 'union' } }, turns: [
    { text: 'how many if they ended at lakeside and rode 20 mins or more? just checking',
      intent: read({ destinationStation: 'lakeside', minDurationMinutes: 20 }) },
    { text: 'for that count, drop the minimum only',
      intent: { type: 'read_only', query: { operation: 'count', scope: 'previous_count',
        overrides: [{ kind: 'clear_filter', field: 'minDurationMinutes' }] } } },
    { text: 'ok now how many in the actual dashboard?', intent: read({}), critical: true },
  ] },
  { id: 'same-count-after-edit', initial: { filters: { station: 'market' } }, turns: [
    { text: 'if pickup was Union how many trips? leave the dashboard', intent: read({ station: 'union' }) },
    { text: 'make the dashboard show Riverside starts now', steps: [patch({ station: 'riverside' })] },
    { text: 'go back to that count you gave me, but just Fridays this time',
      intent: previousCount({ dayOfWeek: 'friday' }), critical: true },
  ] },
  { id: 'previous-count-in-new-chat', initial: { filters: { station: 'riverside' } }, turns: [
    { text: 'and for that last count just Fridays', intent: previousCount({ dayOfWeek: 'friday' }) },
    { text: 'i mean count whats on this dashboard now', intent: read({}) },
    { text: 'thx, for that count do Fri only', intent: previousCount({ dayOfWeek: 'friday' }), critical: true },
  ] },
  { id: 'replace-previous-count-context', initial: { filters: { station: 'central' } }, turns: [
    { text: 'if pickup was Market, whats the count?', intent: read({ station: 'market' }) },
    { text: 'now count trips on my dashboard only', intent: read({}) },
    { text: 'make that last count Wednesdays', intent: previousCount({ dayOfWeek: 'wednesday' }), critical: true },
  ] },
];

export const compactRouterHoldout = [
  { id: 'router-hypothetical-after-change', initial: { filters: { station: 'market' } }, turns: [
    { text: 'set the dashboard to sundays', steps: [patch({ dayOfWeek: 'sunday' })] },
    { text: 'wondering how many if it was rivrsde pickup', intent: read({ station: 'riverside' }) },
    { text: 'for that same number, weekdays instead of sunday',
      intent: { type: 'read_only', query: { operation: 'count', scope: 'previous_count', overrides: [
        { kind: 'clear_filter', field: 'dayOfWeek' },
        { kind: 'set_filter', field: 'dayType', value: 'weekday' },
      ] } }, critical: true },
  ] },
  { id: 'router-lookup-to-edit', initial: { filters: { station: 'union', destinationStation: 'market' } }, turns: [
    { text: 'pull up the 15 minute ride here pls', steps: [lookup(15)] },
    { text: 'oops 18m instead', steps: [lookup(18)] },
    { text: 'leave that ride open but filter the table to 30 min and up',
      steps: [patch({ minDurationMinutes: 30 })], critical: true },
  ] },
  { id: 'router-unavailable-value', turns: [
    { text: 'use the station down from my office', outcome: 'clarify', routeIntent: 'edit' },
    { text: 'meant lakeside starts, the electric bikes', steps: [patch({ station: 'lakeside', bikeType: 'e-bike' })] },
    { text: 'same view but how many would it be if they were classic?', intent: read({ bikeType: 'classic' }), critical: true },
  ] },
];

const blindRoute = { filters: { station: 'market', destinationStation: 'central' }, page: 3, sort: 'duration_desc' };

// The prompts and labels were fixed by an independent reviewer before
// access to the experiment. The lookup duration was checked against the fixture.
export const blindRouterHoldout = [
  { id: 'blind-edit-then-page', initial: blindRoute, turns: [
    { text: 'Show me only e-bike rides on this route.', steps: [patch({ bikeType: 'e-bike' })] },
    { text: 'Next page, please.', steps: [next], critical: true },
  ] },
  { id: 'blind-count-then-page', initial: blindRoute, turns: [
    { text: 'How many e-bike rides are on this route?', intent: read({ bikeType: 'e-bike' }) },
    { text: 'Next page, please.', steps: [next], critical: true },
  ] },
  { id: 'blind-count-after-chart', initial: { filters: { station: 'lakeside', bikeType: 'classic' }, page: 2 }, turns: [
    { text: 'Across all trips, how many weekend rides left Union?',
      intent: read({ station: 'union', dayType: 'weekend' }, 'all_trips') },
    { text: 'Switch the chart to bars.', steps: [chart('bar')] },
    { text: 'Of that count, how many lasted at least 25 minutes?',
      intent: previousCount({ minDurationMinutes: 25 }), critical: true },
  ] },
  { id: 'blind-open-after-clarification', initial: { filters: { station: 'riverside', destinationStation: 'union' } }, turns: [
    { text: 'Open the ride from Riverside to Union.', outcome: 'clarify', routeIntent: 'trip_lookup' },
    { text: 'The 14-minute one.', steps: [{ kind: 'lookup', departure: 'riverside', arrival: 'union', minutes: 14 }],
      critical: true },
  ] },
];

export const lunaFocusReplay = [
  ...routingReplay.filter(chat => ['answer-without-moving', 'keep-sort-on-page'].includes(chat.id)),
  ...countContextReplay.filter(chat => chat.id === 'station-count-contrast'),
  ...compactRouterHoldout.filter(chat => chat.id === 'router-unavailable-value'),
];

// Authored and labeled independently before the reviewer saw any prompts, models, or scores.
export const lunaFocusBlind = [
  { id: 'luna-blind-dashboard-count', initial: { filters: { bikeType: 'classic' }, sort: 'duration_desc' }, turns: [
    { text: 'How many of these rides started at Market?', intent: read({ station: 'market' }) },
    { text: 'What’s the total for the dashboard itself?', intent: read({}), critical: true },
  ] },
  { id: 'luna-blind-previous-count', initial: { filters: { bikeType: 'e-bike' }, sort: 'duration_desc' }, turns: [
    { text: 'How many of these rides ended at Union on weekdays?',
      intent: read({ destinationStation: 'union', dayType: 'weekday' }) },
    { text: 'And how many of those lasted at least 15 minutes?',
      intent: previousCount({ minDurationMinutes: 15 }), critical: true },
  ] },
  { id: 'luna-blind-paging-same-sort', initial: { page: 2, sort: 'duration_desc' }, turns: [
    { text: 'Keep the longest rides first and show me the batch just before this one.',
      steps: [{ kind: 'page_offset', offset: -1 }] },
    { text: 'One batch forward from here, please.', steps: [next], critical: true },
  ] },
  { id: 'luna-blind-paging-after-reset', initial: { page: 2, sort: 'duration_desc' }, turns: [
    { text: 'Show me classic-bike rides with the shortest ones first.',
      steps: [patch({ bikeType: 'classic' }), { kind: 'sort', sort: 'duration_asc' }] },
    { text: 'What comes immediately after this batch?', steps: [next], critical: true },
  ] },
];

export const lunaPagingReplay = [
  lunaFocusReplay.find(chat => chat.id === 'keep-sort-on-page'),
  ...lunaFocusBlind.slice(0, 2),
];

// Independent author supplied the paired prompts and expected pages before seeing either contract.
const blindPageStart = { page: 2, sort: 'duration_asc', trendMode: 'bar' };
const blindSortStart = { page: 3, sort: 'duration_asc' };
const blindChartOpening = { text: 'Could you switch the chart to a line chart?', steps: [chart('line')] };
const blindSortOpening = {
  text: 'Sort the trips by longest ride first, then go to the next page of the results.',
  steps: [{ kind: 'sort', sort: 'duration_desc' }, next],
};
const previousPage = { kind: 'page_offset', offset: -1 };

export const lunaPagingBlind = [
  { id: 'page-blind-chart-back', initial: blindPageStart, turns: [
    blindChartOpening,
    { text: 'Go to the previous page of the trips table.', steps: [previousPage], critical: true },
  ] },
  { id: 'page-blind-chart-forward', initial: blindPageStart, turns: [
    blindChartOpening,
    { text: 'Go to the next page of the trips table.', steps: [next], critical: true },
  ] },
  { id: 'page-blind-sort-back', initial: blindSortStart, turns: [
    blindSortOpening,
    { text: 'One page back, please.', steps: [previousPage], critical: true },
  ] },
  { id: 'page-blind-sort-forward', initial: blindSortStart, turns: [
    blindSortOpening,
    { text: 'One page forward, please.', steps: [next], critical: true },
  ] },
];
