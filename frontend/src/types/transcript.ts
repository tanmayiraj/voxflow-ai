export type LanguageMode = "hi-en" | "hi" | "en" | "auto";
export type TranscriptSource = "live" | "manual";

export interface Transcript {
  id: string;
  title: string;
  content: string;
  language_mode: LanguageMode;
  source: TranscriptSource;
  duration_seconds: number;
  created_at: string;
  updated_at: string;
}

export interface TranscriptListResponse {
  items: Transcript[];
  total: number;
  limit: number;
  offset: number;
}

export interface TranscriptCreatePayload {
  title: string;
  content: string;
  language_mode: LanguageMode;
  source?: TranscriptSource;
  duration_seconds?: number;
}

export interface TranscriptUpdatePayload {
  title?: string;
  content?: string;
  language_mode?: LanguageMode;
  duration_seconds?: number;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  database: "connected" | "not_configured" | "error";
  detail?: string | null;
}

export type WsServerMessage =
  | {
      type: "ready";
      transcript_id: string;
      model: string;
      language_mode: LanguageMode;
    }
  | {
      type: "transcript";
      transcript_id: string;
      is_final: boolean;
      delta: string;
      partial_text: string;
      full_text: string;
    }
  | {
      type: "stopped";
      transcript_id: string;
      full_text: string;
      duration_seconds: number;
    }
  | {
      type: "pong";
    }
  | {
      type: "error";
      code: string;
      detail: string;
    };

export const LANGUAGE_LABELS: Record<LanguageMode, string> = {
  "hi-en": "Hindi + English (Hinglish)",
  hi: "Hindi (हिन्दी)",
  en: "English",
  auto: "Auto-Detect",
};
