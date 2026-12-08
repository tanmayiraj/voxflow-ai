import React from "react";
import {
  ArrowRight,
  Clock,
  FileText,
  Languages,
  Mic,
  Plus,
  Sparkles,
} from "lucide-react";
import { LANGUAGE_LABELS, type Transcript } from "../types/transcript";
import { formatDateTime, formatDurationHuman } from "../utils/format";

interface DashboardViewProps {
  transcripts: Transcript[];
  totalCount: number;
  loading: boolean;
  onStartRecording: () => void;
  onCreateManual: () => void;
  onOpenTranscript: (transcript: Transcript) => void;
  onViewAllHistory: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  transcripts,
  totalCount,
  loading,
  onStartRecording,
  onCreateManual,
  onOpenTranscript,
  onViewAllHistory,
}) => {
  const totalSeconds = transcripts.reduce(
    (sum, item) => sum + (item.duration_seconds || 0),
    0
  );
  const liveCount = transcripts.filter((item) => item.source === "live").length;
  const recent = transcripts.slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Hero Quick Action Card */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-gradient-to-br from-blue-100/70 via-indigo-100/60 to-violet-100/70 blur-2xl" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              <Sparkles className="h-3.5 w-3.5 text-violet-600" />
              Powered by Gemini 3.5 Transcribe Live
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Real-Time Hindi &amp; English Voice Intelligence
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
              Stream microphone audio directly over WebSockets for low-latency Hinglish
              speech-to-text transcription, automatically persisted to Neon PostgreSQL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onStartRecording}
              className="inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white shadow-elevated transition hover:from-blue-700 hover:to-violet-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              <Mic className="h-4 w-4" />
              Start Live Recording
            </button>
            <button
              type="button"
              onClick={onCreateManual}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-300"
            >
              <Plus className="h-4 w-4" />
              New Note
            </button>
          </div>
        </div>
      </section>

      {/* Metrics Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Transcriptions
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FileText className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : totalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {liveCount} live sessions recorded
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Recording Time
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : formatDurationHuman(totalSeconds)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            16 kHz mono PCM streaming audio
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Language Support
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Languages className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-xl font-bold text-slate-900">
            Hindi + English
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Code-mixed Hinglish, Hindi &amp; English
          </p>
        </div>
      </section>

      {/* Recent Activity */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-card">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
            <p className="text-xs text-slate-500">
              Latest saved live sessions and manual transcripts
            </p>
          </div>
          <button
            type="button"
            onClick={onViewAllHistory}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 transition hover:text-blue-700"
          >
            View all history
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="space-y-3 p-6">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-16 animate-pulse rounded-xl bg-slate-100"
              />
            ))}
          </div>
        ) : recent.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Mic className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              No transcripts yet
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Start a live microphone session to see your transcripts here.
            </p>
            <button
              type="button"
              onClick={onStartRecording}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              <Mic className="h-3.5 w-3.5" />
              Record First Session
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpenTranscript(item)}
                  className="flex w-full flex-col gap-2 px-6 py-4 text-left transition hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">
                        {item.title}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          item.source === "live"
                            ? "bg-blue-50 text-blue-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {item.source === "live" ? "Live" : "Manual"}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                        {LANGUAGE_LABELS[item.language_mode] ?? item.language_mode}
                      </span>
                    </div>
                    <p className="line-clamp-1 text-xs text-slate-500">
                      {item.content || "No transcription text captured."}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-4 text-xs text-slate-500">
                    <span>{formatDurationHuman(item.duration_seconds)}</span>
                    <span>{formatDateTime(item.created_at)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
