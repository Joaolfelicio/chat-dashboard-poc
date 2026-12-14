import type { FleetView } from './fleetState';
import type { DashboardView } from './session';

export function Suggestions({ view, fleet, draftPrompt }: { view?: DashboardView; fleet?: FleetView; draftPrompt: (text: string) => void }) {
  const prompts: [label: string, prompt: string][] = [];
  if (fleet?.snapshot) {
    prompts.push(['Waiting on me', 'What is waiting on me in this view?']);
    if (fleet.snapshot.rows.length) prompts.push(['Open first job', 'Open the first job in this view']);
  }
  if (view) {
    if (!Object.keys(view.query.filters).length) prompts.push(['Weekend rides', 'Show weekend rides from downtown stations in June']);
    if (view.snapshot.table.page < view.snapshot.table.pageCount) prompts.push(['Next page', 'Go to the next page']);
    if (view.trendMode === 'line') prompts.push(['Switch to bars', 'Switch to bars']);
    const firstTrip = view.snapshot.table.rows[0];
    if (firstTrip) prompts.push([`Open trip #${firstTrip.id}`, `Open trip #${firstTrip.id}`]);
  }
  if (!prompts.length) return null;

  return <div className="suggestions" aria-label="Suggested prompts">
    {prompts.map(([label, prompt]) => <button type="button" key={label} onClick={() => draftPrompt(prompt)}>{label}</button>)}
  </div>;
}
