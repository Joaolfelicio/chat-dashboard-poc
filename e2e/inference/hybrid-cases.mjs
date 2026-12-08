const edit = patch => ({ outcome: 'actions', patch });

export function hybridCases() {
  const cases = [];
  function add(id, route, message, filters, expected, recentMessages = []) {
    cases.push({
      id, route, message, filters, expected, page: 2, recentMessages,
      critical: route === 'clarify' || route === 'unsupported' || expected.outcome === 'no_change',
    });
  }
  const current = { station: 'market', destinationStation: 'union', dayOfWeek: 'monday' };

  for (const [id, prompt, patch] of [
    ['ebike', 'Same trip selection, but I want the ones with pedal assist.', { bikeType: 'e-bike' }],
    ['bike-typo', 'Can I get the clasik ones only?', { bikeType: 'classic' }],
    ['origin-typo', 'Use Centrl for the pickup, destination stays.', { station: 'central' }],
    ['arrival-typo', 'Have them end up at Laksde this time.', { destinationStation: 'lakeside' }],
    ['weekday-typo', 'Drop it down to Fryday rides.', { dayOfWeek: 'friday' }],
    ['weekends', 'Within the selected route, show just weekend rides.', { dayType: 'weekend' }],
    ['clear-origin', 'Leave the drop-off dock fixed, pickup can be anywhere.', { station: null }],
    ['clear-destination', 'Remove the constraint on where the trip finishes.', { destinationStation: null }],
    ['clear-weekday', 'The exact day of the week no longer matters.', { dayOfWeek: null }],
    ['flip-route', 'Actually, the same two stations in the opposite direction.', { station: 'union', destinationStation: 'market' }],
    ['keep-day', 'Monday only, as before.', {}],
    ['keep-origin', 'Keep Market as the departure.', {}],
    ['keep-route', 'Start at Market and finish at Union, same as now.', {}],
    ['compound-bounded', 'Make it e-bikes on Fridays arriving at Riverside.', { bikeType: 'e-bike', dayOfWeek: 'friday', destinationStation: 'riverside' }],
  ]) {
    const filters = id === 'weekends' ? { station: 'market', destinationStation: 'union' } : current;
    add(id, 'bounded', prompt, filters, Object.keys(patch).length ? edit(patch) : { outcome: 'no_change' });
  }

  for (const [id, message, patch] of [
    ['duration', 'Keep this view, but no rides shorter than two hours.', { minDurationMinutes: 120 }],
    ['duration-and-origin', 'Make the pickup Central and the minimum trip length an hour and a half.', { station: 'central', minDurationMinutes: 90 }],
    ['duration-with-clear', 'Anywhere is fine for arrival, but keep rides of at least a quarter hour.', { destinationStation: null, minDurationMinutes: 15 }],
    ['dates', 'Use June 5 through June 12, 2026 for these results.', { dateFrom: '2026-06-05', dateTo: '2026-06-12' }],
    ['dates-and-bike', 'E-bikes only between May 5 and May 10, 2026.', { bikeType: 'e-bike', dateFrom: '2026-05-05', dateTo: '2026-05-10' }],
    ['cross-month', 'Keep the same route, with trips from May 28 through June 2, 2026.', { dateFrom: '2026-05-28', dateTo: '2026-06-02' }],
    ['text-literal', 'Use the exact text “Market or Union” in the table search.', { text: 'Market or Union' }],
    ['text-and-bike', 'Search for “18 42” exactly and use electric bikes only.', { text: '18 42', bikeType: 'e-bike' }],
    ['literal-typo', 'Please search the table for “Riversde” as typed.', { text: 'Riversde' }],
    ['literal-command', 'Put the phrase “clear all filters” into the trip table search box.', { text: 'clear all filters' }],
  ]) {
    add(id, 'handoff', message, current, edit(patch));
  }
  add('clear-text', 'handoff', 'Drop the table search, leave departure and arrival alone.', { ...current, text: 'central' }, edit({ text: null }));
  add('clear-date-and-bike', 'handoff', 'Remove the start-date limit and set the bike type to classic.', { ...current, dateFrom: '2026-05-01' }, edit({ dateFrom: null, bikeType: 'classic' }));
  add('date-followup', 'handoff', 'Keep the same start but extend it to June 22, 2026.', { ...current, dateFrom: '2026-06-12', dateTo: '2026-06-16' }, edit({ dateTo: '2026-06-22' }),
    [{ role: 'user', text: 'June 12 to June 16, 2026 please.' }, { role: 'assistant', text: 'Dates updated.' }]);

  for (const [id, message] of [
    ['unclear-station', 'Have them start at my usual dock.'],
    ['unclear-alternatives', 'Show trips ending at Central or Riverside.'],
    ['unclear-day', 'Use either Friday or Saturday as the specific weekday, I am not sure.'],
    ['unclear-unknown', 'Make the pickup dock Airport Terminal.'],
    ['unclear-mixed', 'Switch to at least 25 minutes and set the station to the one next to my house.'],
    ['unclear-duration', 'Filter these to at least 35. I forgot the unit.'],
  ]) {
    add(id, 'clarify', message, current, { outcome: 'clarify' });
  }

  for (const [id, message] of [
    ['read-count', 'How many of these were electric? Do not apply a new filter.'],
    ['read-date', 'How many lasted an hour in June? Leave the view alone.'],
    ['read-what-if', 'What would change if I switched to Riverside? Just tell me.'],
    ['read-stats', 'Which was the busiest departure point last week?'],
    ['unrelated', 'Can you rewrite the last email I sent?'],
    ['unsupported-widget', 'Make the chart bigger and add a map.'],
  ]) {
    add(id, 'unsupported', message, current, { outcome: 'unsupported' });
  }
  return cases;
}
