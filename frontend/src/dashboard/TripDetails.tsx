import { useLayoutEffect, useRef } from 'react';
import type { TripDetail } from '../api/contracts';
import { bikeLabel } from './TripTable';

const date = new Intl.DateTimeFormat('en-US', {
  month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const clock = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago',
});

export function TripDetails({ detail, close }: { detail: TripDetail; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { trip } = detail;
  useLayoutEffect(() => heading.current?.focus(), [trip.id]);

  return <aside className="trip-details" aria-labelledby="trip-detail-heading"
    onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
    <header className="panel-heading">
      <h2 ref={heading} id="trip-detail-heading" tabIndex={-1}>Trip #{trip.id}</h2>
      <button type="button" className="icon-button" aria-label="Close trip details" onClick={close}>×</button>
    </header>
    <dl className="trip-summary">
      <div><dt>Service date</dt><dd>{date.format(new Date(trip.serviceDate))}</dd></div>
      <div><dt>Bike</dt><dd>{bikeLabel(trip.bikeType)}</dd></div>
      <div><dt>Duration</dt><dd>{trip.durationMinutes} min</dd></div>
      <div><dt>Distance</dt><dd>{detail.distanceKm.toFixed(1)} km</dd></div>
    </dl>
    <dl className="trip-journey">
      <div><dt>Departure</dt><dd>{trip.originStation}<small>{clock.format(new Date(detail.departureTime))}</small></dd></div>
      <div><dt>Arrival</dt><dd>{detail.destinationStation}<small>{clock.format(new Date(detail.arrivalTime))}</small></dd></div>
    </dl>
  </aside>;
}
