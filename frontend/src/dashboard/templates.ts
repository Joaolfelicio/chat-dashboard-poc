import { stations, templateId, type DashboardQuery } from '../api/contracts';

export const bikeShare = {
  id: templateId,
  title: 'Bike-share trips',
  widgets: ['weekly', 'station', 'dayOfWeek', 'duration', 'bikeType'],
  filterTypes: ['dateFrom', 'dateTo', 'text', 'station', 'destinationStation', 'dayType', 'dayOfWeek', 'bikeType', 'minDurationMinutes'],
  stations,
  startingView: { templateId, filters: {}, sort: 'fixture', page: 1 } satisfies DashboardQuery,
} as const;

export const fleetMaintenance = { id: 'fleet-maintenance', title: 'Fleet maintenance' } as const;
