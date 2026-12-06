import { useEffect, useId, useState, type FormEvent } from 'react';
import { stations, type DashboardAction, type FilterSet } from '../api/contracts';

type FilterKey = keyof FilterSet;

const stationOptions = [['downtown', 'Downtown stations'], ...stations] as const;
const dayOptions = [['weekday', 'Weekdays'], ['weekend', 'Weekends']] as const;
const weekDayOptions = [
  ['monday', 'Monday'], ['tuesday', 'Tuesday'], ['wednesday', 'Wednesday'], ['thursday', 'Thursday'],
  ['friday', 'Friday'], ['saturday', 'Saturday'], ['sunday', 'Sunday'],
] as const;
const bikeOptions = [['classic', 'Classic'], ['e-bike', 'E-bike']] as const;
type Option = readonly [value: string, label: string];

function FilterSelect({ title, choices, value, onChange }: {
  title: string; choices: readonly Option[]; value?: string | null; onChange: (value: string) => void;
}) {
  const id = useId();
  return <div className="select-field"><label htmlFor={id}>{title}</label>
    <select id={id} value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
      <option value="">All</option>
      {choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  </div>;
}

function displayChoice(options: readonly Option[], value: string) {
  return options.find(([key]) => value === key)?.[1] ?? value;
}

function chips(filters: FilterSet) {
  const entries: { keys: FilterKey[]; label: string }[] = [];
  if (filters.dateFrom || filters.dateTo) {
    let label = filters.dateFrom && filters.dateTo
      ? `${filters.dateFrom} to ${filters.dateTo}`
      : filters.dateFrom ? `From ${filters.dateFrom}` : `Through ${filters.dateTo}`;
    if (filters.dateFrom === '2026-06-01' && filters.dateTo === '2026-06-30') label = 'June';
    entries.push({ keys: ['dateFrom', 'dateTo'], label });
  }
  if (filters.text) entries.push({ keys: ['text'], label: `Search: ${filters.text}` });
  if (filters.station) entries.push({ keys: ['station'], label: `From ${displayChoice(stationOptions, filters.station)}` });
  if (filters.destinationStation) entries.push({ keys: ['destinationStation'], label: `To ${displayChoice(stations, filters.destinationStation)}` });
  if (filters.dayType) entries.push({ keys: ['dayType'], label: displayChoice(dayOptions, filters.dayType) });
  if (filters.dayOfWeek) entries.push({ keys: ['dayOfWeek'], label: displayChoice(weekDayOptions, filters.dayOfWeek) });
  if (filters.bikeType) entries.push({ keys: ['bikeType'], label: displayChoice(bikeOptions, filters.bikeType) });
  if (filters.minDurationMinutes != null) entries.push({ keys: ['minDurationMinutes'], label: `At least ${filters.minDurationMinutes} min` });
  return entries;
}

export function Filters({ filters, apply }: { filters: FilterSet; apply: (action: DashboardAction) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterSet>(filters);
  useEffect(() => setDraft(filters), [filters]);

  function field<Key extends FilterKey>(key: Key, value: FilterSet[Key]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const patch: FilterSet = {
      dateFrom: draft.dateFrom || null,
      dateTo: draft.dateTo || null,
      text: draft.text || null,
      station: draft.station || null,
      destinationStation: draft.destinationStation || null,
      dayType: draft.dayType || null,
      dayOfWeek: draft.dayOfWeek || null,
      bikeType: draft.bikeType || null,
      minDurationMinutes: draft.minDurationMinutes ?? null,
    };
    apply({ kind: 'set_filters', patch });
  }

  const entries = chips(filters);
  return <section className="filter-panel" aria-label="Dashboard filters">
    <div className="filter-actions">
      <button type="button" aria-expanded={open} aria-controls="filter-form" onClick={() => setOpen(!open)}>
        Filters
      </button>
      {entries.length === 0 && <span className="muted">All trips</span>}
      {entries.map(({ label, keys }) => <button type="button" className="chip" key={keys[0]}
        aria-label={`Remove ${label} filter`}
        onClick={() => apply({ kind: 'set_filters', patch: Object.fromEntries(keys.map((key) => [key, null])) })}>
        {label} <span aria-hidden="true">×</span>
      </button>)}
      {entries.length > 0 && <button type="button" onClick={() => apply({ kind: 'clear_filters' })}>Clear all filters</button>}
    </div>
    <form id="filter-form" className="filter-form" hidden={!open} onSubmit={submit}>
      <label>Start date<input type="date" value={draft.dateFrom ?? ''} onChange={(event) => field('dateFrom', event.target.value)} /></label>
      <label>End date<input type="date" value={draft.dateTo ?? ''} onChange={(event) => field('dateTo', event.target.value)} /></label>
      <label>Text match<input type="search" value={draft.text ?? ''} maxLength={100}
        onChange={(event) => field('text', event.target.value)} placeholder="Station, bike, or trip ID" /></label>
      <FilterSelect title="Departure station" choices={stationOptions} value={draft.station} onChange={(value) => field('station', value as FilterSet['station'])} />
      <FilterSelect title="Arrival station" choices={stations} value={draft.destinationStation} onChange={(value) => field('destinationStation', value as FilterSet['destinationStation'])} />
      <FilterSelect title="Day type" choices={dayOptions} value={draft.dayType} onChange={(value) => field('dayType', value as FilterSet['dayType'])} />
      <FilterSelect title="Day of week" choices={weekDayOptions} value={draft.dayOfWeek} onChange={(value) => field('dayOfWeek', value as FilterSet['dayOfWeek'])} />
      <FilterSelect title="Bike type" choices={bikeOptions} value={draft.bikeType} onChange={(value) => field('bikeType', value as FilterSet['bikeType'])} />
      <label>Minimum duration (min)<input type="number" value={draft.minDurationMinutes ?? ''} min={0}
        onChange={(event) => field('minDurationMinutes', event.target.value === '' ? null : event.target.valueAsNumber)} /></label>
      <button className="primary" type="submit">Apply filters</button>
    </form>
  </section>;
}
