import type { DashboardResult } from '../api/contracts';

export function bikeLabel(bike: string) {
  return bike === 'classic' ? 'Classic' : 'E-bike';
}

export function TripTable({ table }: { table: DashboardResult['table'] }) {
  return <section className="table-card" aria-labelledby="trip-table-heading">
    <div className="panel-heading">
      <h3 id="trip-table-heading" tabIndex={-1}>Trip table</h3>
      <span className="muted">Page {table.page} of {table.pageCount}</span>
    </div>
    <div className="table-scroll">
      <table aria-labelledby="trip-table-heading">
        <thead><tr><th scope="col">Trip</th><th scope="col">Date</th><th scope="col">Origin</th>
          <th scope="col">Bike</th><th scope="col">Duration</th></tr></thead>
        <tbody>
          {table.rows.map((trip) => <tr key={trip.id}>
            <td>#{trip.id}</td><td>{trip.serviceDate}</td><td>{trip.originStation}</td>
            <td>{bikeLabel(trip.bikeType)}</td><td>{trip.durationMinutes} min</td>
          </tr>)}
          {!table.rows.length && <tr><td colSpan={5}>No trips match these filters.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}
