import React, { useState } from "react";
import {
  Clock,
  Edit3,
  FileText,
  Mic,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { LANGUAGE_LABELS, type Transcript } from "../types/transcript";
import { formatDateTime, formatDurationHuman } from "../utils/format";

interface HistoryViewProps {
  transcripts: Transcript[];
  loading: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenTranscript: (transcript: Transcript) => void;
  onCreateManual: () => void;
  onStartRecording: () => void;
  onDeleteTranscript: (id: string) => Promise<void>;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  transcripts,
  loading,
  searchQuery,
  onSearchChange,
  onOpenTranscript,
  onCreateManual,
  onStartRecording,
  onDeleteTranscript,
}) => {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteClick = async (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id);
      return;
    }
    setDeletingId(id);
    try {
      await onDeleteTranscript(id);
      setConfirmId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Search */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Transcription History
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Search, inspect, edit, or delete transcripts stored in Neon PostgreSQL.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCreateManual}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              New Note
            </button>
            <button
              type="button"
              onClick={onStartRecording}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-blue-700 hover:to-violet-700"
            >
              <Mic className="h-3.5 w-3.5" />
              New Recording
            </button>
          </div>
        </div>

        <div className="relative mt-5">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search transcripts by title or content (Hindi / English)..."
            aria-label="Search transcripts"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      {/* Transcript Cards */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-2xl border border-slate-200/70 bg-white"
            />
          ))}
        </div>
      ) : transcripts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <FileText className="h-5 w-5" />
          </div>
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            {searchQuery
              ? "No matching transcripts found"
              : "Your transcription history is empty"}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {searchQuery
              ? "Try a different search keyword or clear your filter."
              : "Start a live microphone recording or create a manual transcript."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {transcripts.map((item) => (
            <article
              key={item.id}
              className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition hover:border-blue-200 hover:shadow-md"
            >
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <button
                  type="button"
                  onClick={() => onOpenTranscript(item)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900 group-hover:text-blue-700">
                      {item.title}
                    </h3>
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

                  <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600">
                    {item.content || "Empty transcript."}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatDurationHuman(item.duration_seconds)}
                    </span>
                    <span>Created {formatDateTime(item.created_at)}</span>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTranscript(item)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Open
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => handleDeleteClick(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      confirmId === item.id
                        ? "bg-rose-600 text-white hover:bg-rose-700"
                        : "border border-slate-200 bg-white text-rose-600 hover:border-rose-200 hover:bg-rose-50"
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingId === item.id
                      ? "Deleting..."
                      : confirmId === item.id
                        ? "Confirm"
                        : "Delete"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
