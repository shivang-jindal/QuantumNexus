const BASE = '/api/v1';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

interface ErrorPayload {
  error?: { message?: string; issues?: Array<{ message?: string }> };
}

/** Parse a response body without letting malformed JSON mask the status. */
function readJsonBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function errorMessage(payload: unknown, status: number): string {
  const error = (payload as ErrorPayload | null)?.error;
  return (
    error?.message ??
    (Array.isArray(error?.issues) ? error.issues[0]?.message : undefined) ??
    `Request failed with ${status}`
  );
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text();
  const payload = readJsonBody(text);
  if (!response.ok) throw new ApiError(errorMessage(payload, response.status), response.status);
  return payload as T;
}

/*
 * `credentials: 'include'` keeps the HTTP-only session cookie flowing on every
 * call, including the cross-origin setup where the client and API are served
 * from different ports.
 */
export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers: { accept: 'application/json' }
  });
  return parse<T>(response);
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  return parse<T>(response);
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  });
  return parse<T>(response);
}

export async function apiDelete(path: string): Promise<void> {
  const response = await fetch(`${BASE}${path}`, { method: 'DELETE', credentials: 'include' });
  if (!response.ok) {
    const payload = readJsonBody(await response.text());
    throw new ApiError(errorMessage(payload, response.status), response.status);
  }
}

export function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}
