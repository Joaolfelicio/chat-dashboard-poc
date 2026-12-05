import type { DashboardView } from './session';

export const weekendPrompt = 'Show weekend rides from downtown stations in June';

export function Suggestions({ view, draftPrompt }: { view?: DashboardView; draftPrompt: (text: string) => void }) {
  if (!view) return null;
  const prompts: [label: string, prompt: string][] = [];
  if (!Object.keys(view.query.filters).length) prompts.push(['Weekend rides', weekendPrompt]);
  if (view.snapshot.table.page < view.snapshot.table.pageCount) prompts.push(['Next page', 'Go to the next page']);
  if (view.trendMode === 'line') prompts.push(['Switch to bars', 'Switch to bars']);
  const firstTrip = view.snapshot.table.rows[0];
  if (firstTrip) prompts.push([`Open trip #${firstTrip.id}`, `Open trip #${firstTrip.id}`]);
  if (!prompts.length) return null;

  return <div className="suggestions" aria-label="Suggested prompts">
    {prompts.map(([label, prompt]) => <button type="button" key={label} onClick={() => draftPrompt(prompt)}>{label}</button>)}
  </div>;
}
