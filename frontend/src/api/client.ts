import { readAssistantStream, AssistantStreamError, type StreamProgress } from './assistantStream';
import type { FleetAssigneeOptions, FleetAssignment, FleetInterpretRequest, FleetMatch, FleetProposal, FleetQuery, FleetSnapshot } from '../chat/fleetState';
import type { MaintenanceJobDetail } from '../dashboard/MaintenanceDetails';
import {
  isAssistantSource, type AdoptionEvent, type DashboardQuery, type DashboardResult,
  type Interpretation, type InterpretRequest, type TripDetail, type TripRow,
} from './contracts';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }

  get temporary() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

async function request(path: string, method: string, body?: unknown, headers?: Record<string, string>): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError(0, 'network', 'The service could not be reached. Try again.');
  }
  if (!response.ok) {
    const error = await response.json().catch(() => undefined);
    throw new ApiError(
      response.status,
      typeof error?.code === 'string' ? error.code : 'request_failed',
      typeof error?.message === 'string' ? error.message : 'The request failed. Try again.',
    );
  }
  return response;
}

async function readJson<T>(path: string, method: string, body?: unknown): Promise<T> {
  return decodeJson<T>(await request(path, method, body));
}

async function decodeJson<T>(response: Response): Promise<T> {
  try {
    return await response.json() as T;
  } catch {
    throw new ApiError(502, 'invalid_response', 'The service returned an unexpected response. Try again.');
  }
}

export const loadDashboard = (query: DashboardQuery) =>
  readJson<DashboardResult>('/api/dashboard', 'QUERY', query);

export const loadFleetDashboard = (query: FleetQuery) =>
  readJson<FleetSnapshot>('/api/dashboard', 'QUERY', query);

export const loadFleetAssignees = (shopId: string, scope: FleetAssignment, text: string, matchMode: FleetMatch, offset = 0) =>
  readJson<FleetAssigneeOptions>('/api/dashboard/assignees', 'QUERY', {
    templateId: 'fleet-maintenance', shopId, scope, text, matchMode, offset,
  });

export const loadMaintenanceDetail = (shopId: string, jobId: string) =>
  readJson<MaintenanceJobDetail>(`/api/maintenance/shops/${encodeURIComponent(shopId)}/jobs/${encodeURIComponent(jobId)}`, 'GET');

export async function loadDashboardRows(query: DashboardQuery) {
  return decodeJson<TripRow[]>(await request('/api/dashboard', 'QUERY', query, { 'Dashboard-Projection': 'table' }));
}

export const interpret = (message: InterpretRequest, onProgress: (progress: StreamProgress) => void) =>
  interpretResponse<Interpretation>(message, onProgress);

export const interpretFleet = (message: FleetInterpretRequest, onProgress: (progress: StreamProgress) => void) =>
  interpretResponse<FleetProposal>(message, onProgress);

async function interpretResponse<T>(message: InterpretRequest | FleetInterpretRequest, onProgress: (progress: StreamProgress) => void) {
  const response = await request('/api/assistant/interpret', 'POST', message, { Accept: 'text/event-stream, application/json' });
  if (response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
    try {
      const result = await readAssistantStream<T>(response.body, onProgress);
      return { ...result, source: isAssistantSource(result.source) ? result.source : undefined };
    } catch (error) {
      if (error instanceof AssistantStreamError) {
        throw new ApiError(error.status, error.code, error.message);
      }
      throw new ApiError(502, 'invalid_response', 'The assistant response was interrupted. Try again.');
    }
  }
  const source = response.headers.get('Assistant-Source');
  const duration = response.headers.get('Server-Timing')?.split('model;dur=')[1];
  const input = response.headers.get('Assistant-Input-Tokens');
  const output = response.headers.get('Assistant-Output-Tokens');
  return {
    proposal: await decodeJson<T>(response),
    source: isAssistantSource(source) ? source : undefined,
    modelMs: duration ? Number(duration) : undefined,
    usage: input !== null && output !== null ? { inputTokens: Number(input), outputTokens: Number(output) } : undefined,
  };
}

export const loadTrip = (id: number) => readJson<TripDetail>(`/api/trips/${id}`, 'GET');

export async function recordAdoption(event: AdoptionEvent): Promise<void> {
  await request('/api/analytics/interactions', 'POST', event);
}
