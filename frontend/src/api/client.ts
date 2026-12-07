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

export async function loadDashboardRows(query: DashboardQuery) {
  return decodeJson<TripRow[]>(await request('/api/dashboard', 'QUERY', query, { 'Dashboard-Projection': 'table' }));
}

export async function interpret(message: InterpretRequest) {
  const response = await request('/api/assistant/interpret', 'POST', message);
  const source = response.headers.get('Assistant-Source');
  return {
    proposal: await decodeJson<Interpretation>(response),
    source: isAssistantSource(source) ? source : undefined,
  };
}

export const loadTrip = (id: number) => readJson<TripDetail>(`/api/trips/${id}`, 'GET');

export async function recordAdoption(event: AdoptionEvent): Promise<void> {
  await request('/api/analytics/interactions', 'POST', event);
}
