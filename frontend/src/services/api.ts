import type {
  HealthResponse,
  Transcript,
  TranscriptCreatePayload,
  TranscriptListResponse,
  TranscriptUpdatePayload,
} from "../types/transcript";

const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";
export const API_BASE_URL = rawApiUrl.replace(/\/+$/, "");

const rawWsUrl = (import.meta.env.VITE_WS_URL as string | undefined) ?? "";

export function getWebSocketBaseUrl(): string {
  if (rawWsUrl.trim()) {
    return rawWsUrl.trim().replace(/\/+$/, "");
  }
  return API_BASE_URL.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string | Array<{ msg?: string }> };
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body.detail) && body.detail[0]?.msg) {
        detail = body.detail[0].msg;
      }
    } catch {
      // Keep default status detail when body isn't JSON
    }
    throw new ApiError(detail, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/health`);
  const body = (await response.json()) as HealthResponse;
  return body;
}

export async function listTranscripts(
  query = "",
  limit = 100,
  offset = 0
): Promise<TranscriptListResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (query.trim()) {
    params.set("q", query.trim());
  }
  return requestJson<TranscriptListResponse>(`/api/transcripts?${params.toString()}`);
}

export async function getTranscript(id: string): Promise<Transcript> {
  return requestJson<Transcript>(`/api/transcripts/${encodeURIComponent(id)}`);
}

export async function createTranscript(payload: TranscriptCreatePayload): Promise<Transcript> {
  return requestJson<Transcript>("/api/transcripts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateTranscript(
  id: string,
  payload: TranscriptUpdatePayload
): Promise<Transcript> {
  return requestJson<Transcript>(`/api/transcripts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteTranscript(id: string): Promise<void> {
  await requestJson<void>(`/api/transcripts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
