import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const stations = [
  { id: 'central', name: 'Central', downtown: true },
  { id: 'market', name: 'Market', downtown: true },
  { id: 'union', name: 'Union', downtown: true },
  { id: 'riverside', name: 'Riverside', downtown: false },
  { id: 'west-park', name: 'West Park', downtown: false },
  { id: 'lakeside', name: 'Lakeside', downtown: false },
];

const start = Date.UTC(2026, 3, 6);
const dayLength = 86_400_000;
const weeks = 12;
const serviceDateAt = (day) => new Date(start + day * dayLength).toISOString().slice(0, 10);

function timestamp(day, minute) {
  const date = serviceDateAt(day + Math.floor(minute / (24 * 60)));
  const hour = String(Math.floor(minute / 60) % 24).padStart(2, '0');
  const clockMinute = String(minute % 60).padStart(2, '0');
  // The entire fixture is within daylight saving time in America/Chicago.
  return `${date}T${hour}:${clockMinute}:00-05:00`;
}

let nextTripId = 1;
const trips = Array.from({ length: weeks * 7 }, (_, day) => {
  const weekend = day % 7 >= 5;
  const dailyTrips = 5 + Math.floor(day / 14) + (day * 13 % 8) + (weekend ? 3 : 0);
  return Array.from({ length: dailyTrips }, (_, ride) => {
    const stationIndex = day * 7 + ride * 17 + ride % 4;
    const durationMinutes = 4 + (day * 11 + ride * 13) % (34 + (ride % 4) * 11);
    const departureMinute = 420 + (day * 23 + ride * 47) % 790;
    const speedKmh = 11 + (day + ride) % 9;
    return {
      id: nextTripId++,
      serviceDate: serviceDateAt(day),
      originStationId: stations[stationIndex % stations.length].id,
      destinationStationId: stations[(stationIndex + 1 + (day + ride) % (stations.length - 1)) % stations.length].id,
      bikeType: (day + ride * 7) % 5 < 3 ? 'classic' : 'e-bike',
      departureTime: timestamp(day, departureMinute),
      arrivalTime: timestamp(day, departureMinute + durationMinutes),
      durationMinutes,
      distanceKm: Number((speedKmh * durationMinutes / 60).toFixed(1)),
    };
  });
}).flat();

const juneDowntown = trips.filter((trip) => trip.serviceDate.startsWith('2026-06')
  && stations.find((station) => station.id === trip.originStationId).downtown);
const juneWeekends = juneDowntown.filter((trip) => [0, 6].includes(new Date(trip.serviceDate).getUTCDay()))
  .sort((first, second) => second.durationMinutes - first.durationMinutes || first.id - second.id);
const central = trips.filter((trip) => trip.originStationId === 'central'
  && trip.serviceDate >= '2026-06-01' && trip.serviceDate <= '2026-06-14');
const trip984 = trips.find((trip) => trip.id === 984);
assert.deepEqual([trips.length, stations.length, juneDowntown.length, juneWeekends.length,
  juneWeekends[8].id, central.length, trip984.durationMinutes, trip984.bikeType,
  trip984.originStationId, trip984.destinationStationId],
[996, 6, 186, 62, 698, 26, 70, 'classic', 'market', 'union']);

const fixtureJson = [
  '{',
  '  "datasetId": "bike-share-v1",',
  '  "timeZone": "America/Chicago",',
  '  "stations": [',
  stations.map((station) => '    ' + JSON.stringify(station)).join(',\n'),
  '  ],',
  '  "trips": [',
  trips.map((trip) => '    ' + JSON.stringify(trip)).join(',\n'),
  '  ]',
  '}',
  '',
].join('\n');
writeFileSync(new URL('bike-share-v1.json', import.meta.url), fixtureJson);
