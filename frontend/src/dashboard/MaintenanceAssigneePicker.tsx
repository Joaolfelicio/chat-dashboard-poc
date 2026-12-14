import { useEffect, useState } from 'react';
import { loadFleetAssignees } from '../api/client';
import type { FleetAssigneeOptions, FleetAssignment, FleetMatch } from '../chat/fleetState';

export function MaintenanceAssigneePicker({ shopId, apply }: { shopId: string; apply: (filter: unknown) => void }) {
  const [scope, setScope] = useState<FleetAssignment>('any');
  const [mode, setMode] = useState<FleetMatch>('person');
  const [text, setText] = useState('');
  const [offset, setOffset] = useState(0);
  const [options, setOptions] = useState<FleetAssigneeOptions>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setOptions(undefined);
    setFailed(false);
    void loadFleetAssignees(shopId, scope, text.trim(), mode, offset).then((result) => {
      if (current) setOptions(result);
    }).catch(() => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [shopId, scope, text, mode, offset, attempt]);

  return <fieldset className="fleet-assignee">
    <legend>Find assignees</legend>
    <div className="fleet-controls">
      <label>Assignment
        <select value={scope} onChange={(event) => { setOptions(undefined); setOffset(0); setScope(event.target.value as FleetAssignment); }}>
          <option value="any">Any assignment</option><option value="job">Job owner</option>
          <option value="checklist">Checklist step</option><option value="partsOrder">Parts order</option>
        </select>
      </label>
      <label>Name match
        <select value={mode} onChange={(event) => { setOptions(undefined); setOffset(0); setMode(event.target.value as FleetMatch); }}>
          <option value="person">Choose a person</option><option value="startsWith">Starts with</option><option value="contains">Contains</option>
        </select>
      </label>
      <label>Search name
        <input type="search" value={text} maxLength={100} onChange={(event) => { setOptions(undefined); setOffset(0); setText(event.target.value); }} />
      </label>
    </div>
    {failed && <p role="alert">Could not look up assignees. <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry lookup</button></p>}
    {!options && !failed && <p role="status">Looking up assignees…</p>}
    {options && <div>
      <p role="status">{options.total} {options.total === 1 ? 'eligible person' : 'eligible people'}</p>
      {mode !== 'person' && text.trim() && options.total > 0 && <button type="button"
        onClick={() => apply({ scope, nameGroup: { mode, text: text.trim() } })}>Apply all {options.total} matches</button>}
      <ul className="fleet-assignee-list">
        {options.people.map((person) => <li key={person.personId}>
          <button type="button" onClick={() => apply({ scope, personIds: [person.personId] })}>
            {person.displayName} · {person.teamLabel}
          </button>
        </li>)}
      </ul>
      <div className="fleet-controls">
        {offset > 0 && <button type="button" onClick={() => setOffset(Math.max(0, offset - 20))}>Previous assignees</button>}
        {options.continuation !== null && <button type="button" onClick={() => setOffset(options.continuation!)}>Next assignees</button>}
      </div>
    </div>}
  </fieldset>;
}
