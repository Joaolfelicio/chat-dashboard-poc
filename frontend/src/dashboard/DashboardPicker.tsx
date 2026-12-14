import { bikeShare, fleetMaintenance } from './templates';

export function DashboardPicker({ onChoose, onClose, attached }: {
  onChoose: (template: typeof bikeShare.id | typeof fleetMaintenance.id) => void;
  onClose: () => void; attached?: typeof bikeShare.id | typeof fleetMaintenance.id;
}) {
  return <aside className="picker" aria-label="Dashboards" role="region">
    <div className="panel-heading">
      <h2>Dashboards</h2>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close picker">×</button>
    </div>
    {(!attached || attached === bikeShare.id) && <button type="button" className="template-card" onClick={() => onChoose(bikeShare.id)} aria-label={bikeShare.title}>
      <span className="template-icon" aria-hidden="true">↗</span>
      <span><strong>{bikeShare.title}</strong>
        <small>{attached ? 'Open the dashboard attached to this chat' : 'Trips, stations, and ride patterns'}</small></span>
      <span aria-hidden="true">›</span>
    </button>}
    {(!attached || attached === fleetMaintenance.id) && <button type="button" className="template-card"
      onClick={() => onChoose(fleetMaintenance.id)} aria-label={fleetMaintenance.title}>
      <span className="template-icon" aria-hidden="true">↗</span>
      <span><strong>{fleetMaintenance.title}</strong>
        <small>{attached ? 'Open the dashboard attached to this chat' : 'Priorities, service jobs, and blockers'}</small></span>
      <span aria-hidden="true">›</span>
    </button>}
  </aside>;
}
