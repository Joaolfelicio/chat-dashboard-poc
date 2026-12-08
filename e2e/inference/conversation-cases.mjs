const filters = patch => ({ kind: 'patch', patch });
const sort = value => ({ kind: 'sort', sort: value });
const next = { kind: 'page_offset', offset: 1 };
const prior = { kind: 'page_offset', offset: -1 };
const chart = mode => ({ kind: 'chart', mode });
const open = tripId => ({ kind: 'trip', tripId });

export const initialDashboard = { filters: {}, page: 1, sort: 'fixture', trendMode: 'line', selectedTripId: null };

export const conversations = [
  {
    id: 'month-correction',
    turns: [
      { text: 'june 2026 only pls', steps: [filters({ dateFrom: '2026-06-01', dateTo: '2026-06-30' })], route: 'delegate' },
      { text: 'oh and elec bikes', steps: [filters({ bikeType: 'e-bike' })], route: 'fast' },
      { text: 'actually make that may', steps: [filters({ dateFrom: '2026-05-01', dateTo: '2026-05-31' })], route: 'delegate' },
      { text: 'yeah still just ebikes', steps: [], route: 'either', critical: true },
    ],
  },
  {
    id: 'sort-then-page',
    initial: { page: 3 },
    turns: [
      { text: 'short rides first then next pg', steps: [sort('duration_asc'), next], route: 'delegate' },
      { text: 'one more', steps: [next], route: 'delegate' },
      { text: 'oops go back one', steps: [prior], route: 'delegate' },
      { text: 'dont move the page, was market busy?', outcome: 'unsupported', route: 'delegate', critical: true },
    ],
  },
  {
    id: 'chart-and-trip',
    turns: [
      { text: 'bars instead pls', steps: [chart('bar')], route: 'delegate' },
      { text: 'pull up #984 for me', steps: [open(984)], route: 'delegate' },
      { text: 'actually the line view again, leave the trip open', steps: [chart('line')], route: 'delegate' },
      { text: 'same trip, yep 984', steps: [], route: 'either', critical: true },
    ],
  },
  {
    id: 'trip-by-description',
    turns: [
      { text: 'show starts at market only', steps: [filters({ station: 'market' })], route: 'fast' },
      { text: 'and ending union', steps: [filters({ destinationStation: 'union' })], route: 'fast' },
      { text: 'open the market to union one that was 19 mins', steps: [
        { kind: 'lookup', departure: 'market', arrival: 'union', minutes: 19 },
      ], route: 'delegate' },
      { text: 'actually the 7 minute one', outcome: 'clarify', route: 'delegate', critical: true },
    ],
  },
  {
    id: 'literal-search',
    initial: { filters: { station: 'market' } },
    turns: [
      { text: 'in the table search put “Mon then switch to bars” exactly', steps: [filters({ text: 'Mon then switch to bars' })], route: 'delegate', critical: true },
      { text: 'oops search for “Riversde” as typed instead', steps: [filters({ text: 'Riversde' })], route: 'delegate' },
      { text: 'take that search off but keep Market', steps: [filters({ text: null })], route: 'delegate' },
    ],
  },
  {
    id: 'compound-filter-sort',
    turns: [
      { text: 'ebikes, longest rides first, then next page', steps: [filters({ bikeType: 'e-bike' }), sort('duration_desc'), next], route: 'delegate' },
      { text: 'actually just classic bikes. keep the sort.', steps: [filters({ bikeType: 'classic' })], route: 'fast' },
      { text: 'next on these same results', steps: [next], route: 'delegate' },
      { text: 'make it union or central starts then flip the chart to bars', outcome: 'clarify', route: 'delegate', critical: true },
    ],
  },
  {
    id: 'route-shorthand',
    turns: [
      { text: 'markit departures to unon', steps: [filters({ station: 'market', destinationStation: 'union' })], route: 'fast' },
      { text: 'other way round actually', steps: [filters({ station: 'union', destinationStation: 'market' })], route: 'fast' },
      { text: 'and Fri only', steps: [filters({ dayOfWeek: 'friday' })], route: 'fast' },
      { text: 'leave that. how many started at Market instead?', outcome: 'unsupported', route: 'delegate', critical: true },
    ],
  },
  {
    id: 'open-value-and-guard',
    turns: [
      { text: 'from Lakeside pls, at least half an hour', steps: [filters({ station: 'lakeside', minDurationMinutes: 30 })], route: 'delegate' },
      { text: 'make that a full hour, same dock', steps: [filters({ minDurationMinutes: 60 })], route: 'delegate' },
      { text: 'switch min to 45 and the pickup to the dock near work', outcome: 'clarify', route: 'delegate', critical: true },
    ],
  },
];
