import type { ApiErrorBody } from "./types";

/** Error raised for non-2xx API responses, carrying the server's error envelope. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Base URL for API calls. In the browser requests go through the same-origin
 * `/api/v1` proxy; on the server we call the API service directly.
 */
export function apiBase(): string {
  if (typeof window !== "undefined") return "";
  return (process.env.AEROTRACK_API_ORIGIN ?? "http://localhost:8000").replace(/\/$/, "");
}

export type QueryValue = string | number | boolean | null | undefined;

export function buildUrl(path: string, params?: Record<string, QueryValue>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return `${apiBase()}${path}${qs ? `?${qs}` : ""}`;
}

export async function apiGet<T>(
  path: string,
  params?: Record<string, QueryValue>,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(buildUrl(path, params), {
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiError("Unable to reach the AeroTrack API.", 0, "network_error");
  }
  if (!response.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = (await response.json()) as ApiErrorBody;
    } catch {
      // Non-JSON error body (e.g. a proxy error page).
    }
    throw new ApiError(
      body?.error?.message ?? `Request failed with status ${response.status}.`,
      response.status,
      body?.error?.code ?? "http_error",
      body?.error?.request_id,
    );
  }
  return (await response.json()) as T;
}
