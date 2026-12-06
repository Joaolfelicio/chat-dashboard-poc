import { useEffect, useState } from 'react';
import type { DashboardAction, DashboardResult, Sort } from '../api/contracts';

export function bikeLabel(bike: string) {
  return bike === 'classic' ? 'Classic' : 'E-bike';
}

export function TripTable({ table, sort, apply, selectedTripId }: {
  table: DashboardResult['table']; sort: Sort; selectedTripId: number | null; apply: (action: DashboardAction) => void;
}) {
  const [pageNumber, setPageNumber] = useState(String(table.page));
  useEffect(() => setPageNumber(String(table.page)), [table.page]);
  return <section className="table-card" aria-labelledby="trip-table-heading">
    <div className="panel-heading">
      <h3 id="trip-table-heading" tabIndex={-1}>Trip table</h3>
      <label className="sort-label">Duration sort
        <select value={sort} onChange={(event) => apply({ kind: 'set_sort', sort: event.target.value as Sort })}>
          <option value="fixture">Default</option>
          <option value="duration_asc">Shortest first</option>
          <option value="duration_desc">Longest first</option>
        </select>
      </label>
      <span className="muted">Page {table.page} of {table.pageCount}</span>
    </div>
    <div className="table-scroll">
      <table aria-labelledby="trip-table-heading">
        <thead><tr><th scope="col">Trip</th><th scope="col">Date</th><th scope="col">Departure</th><th scope="col">Arrival</th>
          <th scope="col">Bike</th><th scope="col" aria-sort={sort === 'fixture' ? 'none' : sort === 'duration_asc' ? 'ascending' : 'descending'}>Duration</th></tr></thead>
        <tbody>
          {table.rows.map((trip) => <tr key={trip.id}>
            <td><button type="button" className="trip-link" aria-label={`Open details for trip #${trip.id}`}
              aria-expanded={selectedTripId === trip.id}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                apply({ kind: 'open_trip', tripId: trip.id });
              }}>#{trip.id}</button></td><td>{trip.serviceDate}</td><td>{trip.originStation}</td>
            <td>{trip.destinationStation ?? '—'}</td><td>{bikeLabel(trip.bikeType)}</td><td>{trip.durationMinutes} min</td>
          </tr>)}
          {!table.rows.length && <tr><td colSpan={6}>No trips match these filters.</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="paging">
      <button type="button" disabled={table.page <= 1} onClick={() => apply({ kind: 'set_page', page: table.page - 1 })}>Previous</button>
      <form onSubmit={(event) => {
        event.preventDefault();
        apply({ kind: 'set_page', page: Number(pageNumber) });
      }}>
        <label htmlFor="page-number" className="visually-hidden">Page number</label>
        <input id="page-number" type="number" min={1} step={1} required value={pageNumber}
          onChange={(event) => setPageNumber(event.target.value)} />
        <button type="submit">Go</button>
      </form>
      <button type="button" disabled={table.page >= table.pageCount} onClick={() => apply({ kind: 'set_page', page: table.page + 1 })}>Next</button>
    </div>
  </section>;
}
