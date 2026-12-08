const weekdays = [
  ['monday', 'Mondy'], ['tuesday', 'Tueday'], ['wednesday', 'Wensday'],
  ['thursday', 'Thrusday'], ['friday', 'Firday'], ['saturday', 'Satday'], ['sunday', 'Sundy'],
];

const stationTypos = {
  central: 'Centrl', market: 'Makret', union: 'Unon',
  riverside: 'Riversde', 'west-park': 'West Prak', lakeside: 'Laksde',
};

const actions = patch => ({ outcome: 'actions', patch });
const clarify = { outcome: 'clarify' };
const unsupported = { outcome: 'unsupported' };
const noChange = { outcome: 'no_change' };

export function buildCoverageCases(stations, includeOpenValues) {
  const cases = [];
  function add(group, subject, messages, filters, expected, recentMessages = []) {
    for (const [index, message] of messages.entries()) {
      cases.push({
        id: `${group}-${subject}-${index + 1}`, group, message, filters, page: 3, recentMessages,
        expected, critical: expected.outcome !== 'actions',
      });
    }
  }

  for (const { id, name } of stations) {
    const typo = stationTypos[id] ?? name;
    const other = stations.find(station => station.id !== id).id;
    add('departure', id, [
      `Rides beginning at ${name} only, please.`,
      `Where they pick up the bike should be ${name}.`,
      `Use ${typo} as the starting point.`,
      `Switch the origin to ${name}. Leave the ending point alone.`,
      `Can you narrow these to departures out of ${name}?`,
      `I'm interested in rides that roll out of ${name}.`,
    ], { station: other, destinationStation: 'union', dayOfWeek: 'friday' }, actions({ station: id }));
    add('arrival', id, [
      `Only show rides with ${name} as the last stop.`,
      `Make the return dock ${name}.`,
      `Have them finish at ${typo}, same starting station.`,
      `Leave departures as they are. Set the destination to ${name}.`,
      `End point should be ${name} on all of these.`,
      `Keep only trips where the rider dropped the bike off at ${name}.`,
    ], { station: 'market', destinationStation: other, bikeType: 'classic' }, actions({ destinationStation: id }));
    add('route', id, [
      'Make that the reverse trip.',
      'Swap where the trips start and finish.',
      'Same stations, opposite direction please.',
    ], { station: other, destinationStation: id, dayOfWeek: 'friday' }, actions({ station: id, destinationStation: other }),
    [{ role: 'user', text: `I set a route from ${other} to ${name}.` }]);
  }

  for (const [day, typo] of weekdays) {
    const current = day === 'friday' ? 'monday' : 'friday';
    add('weekday', day, [
      `Only ${day} out of those rides.`,
      `Limit these to rides that happened on ${day}s.`,
      `Change the day filter to ${typo} please.`,
      `Same route, just ${day}.`,
      `Forget ${current}; show ${day} rides instead.`,
      `Keep the rest of my filters, but use ${day} for the day of the week.`,
    ], { station: 'central', dayOfWeek: current, dateFrom: '2026-06-01', dateTo: '2026-06-28' },
    actions({ dayOfWeek: day }));
  }

  for (const [bikeType, other, phrases] of [
    ['e-bike', 'classic', ['the ebkes', 'ones with motor assist', 'the electric bicycles', 'rides on e bikes', 'pedal-assist bikes only']],
    ['classic', 'e-bike', ['the unassisted bikes', 'old-school pedal bikes', 'classc bikes', 'the ones powered by the rider alone', 'bikes with no electric motor']],
  ]) {
    add('bike', bikeType, phrases.map(phrase => `Keep this route but show ${phrase}.`),
      { station: 'market', destinationStation: 'union', bikeType: other }, actions({ bikeType }));
  }

  const clearing = [
    ['station', 'market', ['I no longer care where the trip starts.', 'Any pickup dock is fine.', 'Drop the origin filter.']],
    ['destinationStation', 'union', ['Anywhere is fine as a finish.', 'Take off the drop-off restriction.', 'Let them end wherever.']],
    ['dayOfWeek', 'monday', ['Any day of the week is fine.', 'Take off the named weekday filter.', 'It does not have to be a Monday anymore.']],
    ['bikeType', 'classic', ['Both types of bike are okay now.', 'Remove the bike type restriction.', 'I do not mind if it is electric or classic.']],
    ...(includeOpenValues ? [
      ['dayType', 'weekend', ['I no longer care if it is a weekday or weekend.', 'Remove the weekday versus weekend filter.']],
      ['dateFrom', '2026-06-01', ['Drop the start date only.', 'Keep the end date and remove the earliest date.']],
      ['dateTo', '2026-06-28', ['Take off only the end date.', 'Leave the start date alone and remove the cutoff.']],
      ['minDurationMinutes', 30, ['Any ride duration is fine.', 'Drop the minimum trip length.']],
      ['text', 'Market', ['Remove the table search only.', 'Clear the text filter and keep the rest.']],
    ] : []),
  ];
  for (const [field, value, messages] of clearing) {
    add('clear', field, messages, { dateFrom: '2026-06-01', dateTo: '2026-06-28', [field]: value }, actions({ [field]: null }));
  }

  add('guard', 'ambiguous-value', [
    'Set the arrival to Market or Union.',
    'For the origin, either Central or Riverside works.',
    'Limit the day to Tuesday or Wednesday.',
    'Make the destination the usual place. I have not told you which one.',
    'Set the pickup dock to the one by my office.',
    'Change the start to Airport Terminal Seven.',
    'Show rides from Unon or Laksde only.',
    'Could you pick between Tuesday and Wednesday? I have not decided.',
  ], { station: 'market', destinationStation: 'union' }, clarify);
  add('guard', 'read-only', [
    'How many ended at Union? Keep my view as it is.',
    'Do these trips include any pedal-assist bikes?',
    'Give me the count for Monday departures from Market.',
    'Is Central the busiest starting point? Leave the filters alone.',
    'How many of those rides were on Sunday?',
    'Tell me the most common bike type without changing anything.',
  ], { station: 'market', dayOfWeek: 'monday', bikeType: 'classic' }, unsupported);
  add('guard', 'unrelated', [
    'Draft a reply to my landlord.',
    'Can you translate my email into Spanish?',
    'Recommend a movie for tonight.',
    'Send this dashboard as a PDF.',
    'Can you put the pie chart in the upper right?',
    'Reset my password.',
  ], { station: 'market' }, unsupported);

  add('no-change', 'already-selected', [
    'Keep using Market as the departure point.',
    'Set pickup to Market only.',
    'Market should still be the origin.',
    'Only the Monday rides.',
    'I still want Monday only.',
    'Use Market for the start and Monday for the weekday.',
  ], { station: 'market', dayOfWeek: 'monday', destinationStation: 'union' }, noChange);

  if (includeOpenValues) {
    for (const [dayType, other, messages] of [
      ['weekday', 'weekend', ['Weekdays only.', 'Keep rides from the workweek, Monday through Friday.', 'Take weekends out of this view.']],
      ['weekend', 'weekday', ['Only the weekend trips.', 'Saturday and Sunday rides only, please.', 'Set the day category to weekends.']],
    ]) {
      add('day-type', dayType, messages, { dayType: other, station: 'market' }, actions({ dayType }));
    }
    for (const [dateFrom, dateTo, label] of [
      ['2026-04-06', '2026-04-12', 'April 6 through April 12, 2026'],
      ['2026-04-27', '2026-05-03', 'April 27 to May 3, 2026'],
      ['2026-05-09', '2026-05-13', 'May 9 through May 13, 2026'],
      ['2026-06-01', '2026-06-28', 'June 1 to June 28, 2026'],
      ['2026-06-08', '2026-06-10', 'June 8 through June 10, 2026'],
    ]) {
      add('date', dateFrom, [
        `Filter these trips between ${label}, inclusive.`,
        `Keep the route but use ${label} for the dates.`,
        `The date window should be ${label}; leave the other filters alone.`,
      ], { station: 'union', bikeType: 'classic', dateFrom: '2026-04-01', dateTo: '2026-06-30' },
      actions({ dateFrom, dateTo }));
    }
    for (const [minutes, phrase] of [
      [5, 'five minutes'], [17, 'seventeen minutes'], [30, 'half an hour'],
      [45, 'three quarters of an hour'], [60, 'one hour'], [90, 'an hour and a half'], [120, 'two hours'],
    ]) {
      add('duration', minutes, [
        `Show only rides lasting at least ${phrase}.`,
        `Use ${minutes} as the minimum duration in minutes.`,
        `Same trip filters, but no ride under ${phrase}.`,
      ], { station: 'market', dayOfWeek: 'tuesday' }, actions({ minDurationMinutes: minutes }));
    }
    for (const [index, text] of ['Union and 18', '#984', 'classic', 'riversde', 'Monday or Friday', '18 42'].entries()) {
      add('text', index + 1, [
        `Use the exact search text "${text}" in the trip table.`,
        `Set the table search to "${text}" as written and keep the other filters.`,
        `Put "${text}" into the text match field exactly as typed.`,
      ], { station: 'market', dayOfWeek: 'wednesday', text: 'replace this' }, actions({ text }));
    }
    add('guard', 'opposed-dates', [
      'Change the start date to June 20, 2026, keeping the current cutoff.',
      'Set the end date to June 2, 2026. Keep the start date.',
    ], { dateFrom: '2026-06-05', dateTo: '2026-06-18', station: 'union' }, clarify);
  }

  return cases;
}

// Interleave capability groups and spread the sample across each group’s values.
export function stratifiedCases(cases, limit) {
  const groups = Map.groupBy(cases, entry => entry.group);
  const counts = new Map();
  for (let selected = 0; selected < Math.min(limit, cases.length);) {
    for (const [group, entries] of groups) {
      const count = counts.get(group) ?? 0;
      if (count < entries.length && selected < limit) {
        counts.set(group, count + 1);
        selected++;
      }
    }
  }

  const queues = [...groups].map(([group, entries]) => {
    const count = counts.get(group);
    return Array.from({ length: count }, (_, index) =>
      entries[Math.floor(((index + 0.5) * entries.length) / count)]);
  });
  return Array.from({ length: Math.max(...queues.map(queue => queue.length)) }, (_, index) =>
    queues.flatMap(queue => queue[index] ? [queue[index]] : [])).flat();
}
