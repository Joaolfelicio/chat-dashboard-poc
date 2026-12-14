import { useState } from 'react';
import type { FleetField, FleetQuery, FleetSnapshot, FleetSort } from '../chat/fleetState';
import { MaintenanceAssigneePicker } from './MaintenanceAssigneePicker';

export type FleetQueryChange = Pick<FleetQuery, 'filters' | 'sort'>;
const operatorLabels = {
  equals: 'Is', contains: 'Contains', atLeast: 'At least', atMost: 'At most', between: 'Between', missing: 'Is empty',
};

function operators(field: FleetField) {
  if (field.kind === 'choice') return ['equals'] as const;
  if (field.kind === 'text') return ['contains', 'equals', 'missing'] as const;
  return ['equals', 'atLeast', 'atMost', 'between', 'missing'] as const;
}

function FilterValue({ field, label, value, change }: {
  field: FleetField; label: string; value: string; change: (value: string) => void;
}) {
  return <label>{label}
    {field.kind === 'choice'
      ? <select value={value} onChange={(event) => change(event.target.value)} required>
        <option value="">Choose…</option>
        {field.values?.map((choice) => <option value={choice} key={choice}>{choice.replace(/([A-Z])/g, ' $1').toLowerCase()}</option>)}
      </select>
      : <input type={field.kind} min={field.kind === 'number' ? 0 : undefined} value={value}
        onChange={(event) => change(event.target.value)} required />}
  </label>;
}

export function MaintenanceFilters({ snapshot, apply }: { snapshot: FleetSnapshot; apply: (change: FleetQueryChange) => void }) {
  const [fieldId, setFieldId] = useState('status');
  const field = snapshot.fields.find((entry) => entry.id === fieldId) ?? snapshot.fields[0];
  const [operator, setOperator] = useState<keyof typeof operatorLabels>('equals');
  const [value, setValue] = useState('');
  const [upper, setUpper] = useState('');
  const [openPanel, setOpenPanel] = useState<'filter' | 'assignee'>();
  const editing = openPanel === 'filter';
  const assigning = openPanel === 'assignee';

  function filter(id: string, criterion: unknown) {
    apply({ filters: { ...snapshot.filters, [id]: criterion }, sort: snapshot.sort });
  }

  function sort(field: string, direction: FleetSort['direction']) {
    apply({ filters: snapshot.filters, sort: field ? { field, direction } : undefined });
  }

  return <section aria-label="Maintenance filters" className="fleet-filters">
    <div className="fleet-controls fleet-toolbar">
      <div className="fleet-toolbar-buttons">
        <button type="button" aria-expanded={editing} onClick={() => setOpenPanel(editing ? undefined : 'filter')}>Filters</button>
        <button type="button" aria-expanded={assigning} onClick={() => setOpenPanel(assigning ? undefined : 'assignee')}>Assignees</button>
      </div>
      <label>Sort field
        <select value={snapshot.sort?.field ?? ''} onChange={(event) => sort(event.target.value, snapshot.sort?.direction ?? 'ascending')}>
          <option value="">Priority order</option>
          {snapshot.fields.map((entry) => <option value={entry.id} key={entry.id}>{entry.label}</option>)}
        </select>
      </label>
      {snapshot.sort && <label>Sort direction
        <select value={snapshot.sort.direction} onChange={(event) => sort(snapshot.sort!.field, event.target.value as FleetSort['direction'])}>
          <option value="ascending">Ascending</option><option value="descending">Descending</option>
        </select>
      </label>}
    </div>
    {editing && <form className="fleet-controls fleet-filter-editor" onSubmit={(event) => {
      event.preventDefault();
      const parsed = (input: string) => field.kind === 'number' ? Number(input) : input.trim();
      filter(field.id, operator === 'missing' ? { operator }
        : operator === 'between' ? { operator, value: parsed(value), upper: parsed(upper) }
        : { operator, value: parsed(value) });
    }}>
      <label>Filter field
        <select value={field.id} onChange={(event) => {
          const target = snapshot.fields.find((entry) => entry.id === event.target.value);
          if (!target) return;
          setFieldId(target.id); setOperator(operators(target)[0]); setValue(''); setUpper('');
        }}>
          {snapshot.fields.map((entry) => <option value={entry.id} key={entry.id}>{entry.label}</option>)}
        </select>
      </label>
      <label>Filter operator
        <select value={operator} onChange={(event) => setOperator(event.target.value as keyof typeof operatorLabels)}>
          {operators(field).map((operation) => <option value={operation} key={operation}>{operatorLabels[operation]}</option>)}
        </select>
      </label>
      {operator !== 'missing' && <FilterValue field={field} label="Filter value" value={value} change={setValue} />}
      {operator === 'between' && <FilterValue field={field} label="Range end" value={upper} change={setUpper} />}
      <button type="submit" className="primary">Apply filter</button>
    </form>}
    {assigning && <MaintenanceAssigneePicker shopId={snapshot.shopId} apply={(criterion) => filter('assignee', criterion)} />}
    {Object.keys(snapshot.filters).length > 0 && <div className="fleet-applied" aria-label="Applied filters">
      {Object.entries(snapshot.filters).map(([id, criterion]) => {
        const label = snapshot.fields.find((entry) => entry.id === id)?.label ?? 'Assignee';
        const count = id === 'assignee' ? (criterion as { personIds: string[] }).personIds.length : null;
        const filter = criterion as { value?: string | number; upper?: string | number; operator?: string };
        const detail = count ? `${count} selected` : filter.operator === 'missing' ? 'Is empty'
          : filter.upper !== undefined ? `${filter.value}–${filter.upper}` : filter.value;
        return <button type="button" key={id} onClick={() => {
          const filters = { ...snapshot.filters };
          delete filters[id];
          apply({ filters, sort: snapshot.sort });
        }} aria-label={`Clear ${label} filter`}><span>{label}{count && ` (${count})`}</span>{!count && detail !== undefined && <span>{detail}</span>} <span aria-hidden="true">×</span></button>;
      })}
    </div>}
  </section>;
}
