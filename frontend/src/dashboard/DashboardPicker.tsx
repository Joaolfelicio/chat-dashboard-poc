import { bikeShare } from './templates';

export function DashboardPicker({ onChoose, onClose, attached }: {
  onChoose: () => void; onClose: () => void; attached: boolean;
}) {
  return <aside className="picker" aria-label="Dashboards" role="region">
    <div className="panel-heading">
      <h2>Dashboards</h2>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close picker">×</button>
    </div>
    <button type="button" className="template-card" onClick={onChoose} aria-label={bikeShare.title}>
      <span className="template-icon" aria-hidden="true">↗</span>
      <span><strong>{bikeShare.title}</strong>
        <small>{attached ? 'Open the dashboard attached to this chat' : 'Trips, stations, and ride patterns'}</small></span>
      <span aria-hidden="true">›</span>
    </button>
  </aside>;
}
