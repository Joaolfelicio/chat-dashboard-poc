const month = name => name === 'may'
  ? { dateFrom: '2026-05-01', dateTo: '2026-05-31' }
  : { dateFrom: '2026-06-01', dateTo: '2026-06-30' };

export const conversations = [
  {
    id: 'rank-switch-month-direction',
    filters: { ...month('may'), station: 'market', bikeType: 'e-bike' },
    turns: [
      { prompt: 'longest 3 of these pls. just the list', ranked: [336, 381, 447] },
      { prompt: 'june i mean, still elec', ranked: [926, 791, 869] },
      { prompt: 'nah shortest two instead, june still', ranked: [731, 650] },
      { prompt: 'pop open the 2nd one on that list', trip: 650, repeats: 3 },
    ],
  },
  {
    id: 'comparison-keep-the-other-group',
    filters: { ...month('june'), destinationStation: 'union', station: 'lakeside' },
    turns: [
      { prompt: 'of the rides into union did more come from markte or central? use these dates',
        counts: ['Market had 14 trips.', 'Central had 10 trips.'] },
      { prompt: 'sry riverside instead of central. same rest', counts: ['tied at 14 trips each.', 'Riverside', 'Market'] },
      { prompt: 'oh May for that matchup, same dropoff', counts: ['Market had 12 trips.', 'Riverside had 13 trips.'] },
      { prompt: 'keep those may dropoffs but weekdays vs wkends this time', counts: ['Weekdays had 37 trips.', 'Weekends had 22 trips.'] },
    ],
  },
  {
    id: 'ambiguous-route-correction',
    filters: { ...month('june'), station: 'market', destinationStation: 'union', bikeType: 'e-bike' },
    turns: [
      { prompt: 'open the 21 min one from here', clarify: true, repeats: 3 },
      { prompt: 'the june 16 one, still the 21min one', trip: 814 },
      { prompt: 'no sorry june twelfth and 10min, same rte', trip: 762 },
      { prompt: 'k reopen the one we just opened', trip: 762 },
    ],
  },
  {
    id: 'duration-selection-and-tie',
    filters: { ...month('june'), station: 'riverside', destinationStation: 'lakeside', bikeType: 'e-bike' },
    turns: [
      { prompt: 'can u pull up the longest ride on this rte', trip: 706 },
      { prompt: 'wait the shortest instead', trip: 783 },
      { prompt: 'same search but 35 min', clarify: true },
      { prompt: 'the 28th, 35 mins', trip: 985 },
    ],
  },
  {
    id: 'analytics-guard-and-clarification',
    filters: { ...month('june'), destinationStation: 'union' },
    turns: [
      { prompt: 'show the biggest rides', clarify: true },
      { prompt: 'by duration. show 20 longest', clarify: true },
      { prompt: 'actually forget the list. compare "Lakeside" and "Market" departures in these results',
        counts: ['Lakeside had 16 trips.', 'Market had 14 trips.'] },
      { prompt: 'and can u compare market with market then', clarify: true },
    ],
  },
];
