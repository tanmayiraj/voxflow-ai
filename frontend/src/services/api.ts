import type {
  HealthResponse,
  Transcript,
  TranscriptCreatePayload,
  TranscriptListResponse,
  TranscriptUpdatePayload,
} from "../types/transcript";

function resolveApiBaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? "").trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    return "http://localhost:8000";
  }

  // Ensure REST calls always use HTTP/HTTPS even if a WebSocket scheme was misconfigured.
  const httpNormalized = trimmed
    .replace(/^wss:\/\//i, "https://")
    .replace(/^ws:\/\//i, "http://");

  return httpNormalized.replace(/\/+$/, "");
}

export const API_BASE_URL = resolveApiBaseUrl(
  import.meta.env.VITE_API_URL as string | undefined
);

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
      const body = (await response.json()) as {
        detail?: string | Array<{ msg?: string }>;
      };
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
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new ApiError(`Health check failed (${response.status})`, response.status);
  }
  return (await response.json()) as HealthResponse;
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
  return requestJson<TranscriptListResponse>(
    `/api/transcripts?${params.toString()}`
  );
}

export async function getTranscript(id: string): Promise<Transcript> {
  return requestJson<Transcript>(
    `/api/transcripts/${encodeURIComponent(id)}`
  );
}

export async function createTranscript(
  payload: TranscriptCreatePayload
): Promise<Transcript> {
  return requestJson<Transcript>("/api/transcripts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateTranscript(
  id: string,
  payload: TranscriptUpdatePayload
): Promise<Transcript> {
  return requestJson<Transcript>(
    `/api/transcripts/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteTranscript(id: string): Promise<void> {
  await requestJson<void>(`/api/transcripts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
