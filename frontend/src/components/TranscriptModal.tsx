import React, { useEffect, useState } from "react";
import { Check, Copy, Save, Trash2, X } from "lucide-react";
import {
  LANGUAGE_LABELS,
  type LanguageMode,
  type Transcript,
} from "../types/transcript";
import { formatDateTime, formatDurationHuman } from "../utils/format";

interface TranscriptModalProps {
  isOpen: boolean;
  transcript: Transcript | null; // null => creating a new manual transcript
  onClose: () => void;
  onSave: (data: {
    id?: string;
    title: string;
    content: string;
    language_mode: LanguageMode;
  }) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export const TranscriptModal: React.FC<TranscriptModalProps> = ({
  isOpen,
  transcript,
  onClose,
  onSave,
  onDelete,
}) => {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [languageMode, setLanguageMode] = useState<LanguageMode>("hi-en");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (transcript) {
      setTitle(transcript.title);
      setContent(transcript.content);
      setLanguageMode(transcript.language_mode);
    } else {
      setTitle("");
      setContent("");
      setLanguageMode("hi-en");
    }
    setConfirmDelete(false);
    setError(null);
  }, [isOpen, transcript]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: transcript?.id,
        title: title.trim(),
        content: content.trim(),
        language_mode: languageMode,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save transcript.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!transcript || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await onDelete(transcript.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete transcript.");
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async () => {
    if (!content.trim()) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transcript-modal-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2
              id="transcript-modal-title"
              className="text-base font-bold text-slate-900"
            >
              {transcript ? "Transcript Details & Editor" : "Create Manual Transcript"}
            </h2>
            {transcript && (
              <p className="mt-0.5 text-xs text-slate-500">
                {transcript.source === "live" ? "Live Recording" : "Manual Note"} ·{" "}
                {formatDurationHuman(transcript.duration_seconds)} ·{" "}
                {formatDateTime(transcript.created_at)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="modal-title"
                className="block text-xs font-semibold text-slate-700"
              >
                Title
              </label>
              <input
                id="modal-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Interview Notes – Hindi & English"
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="modal-language"
                className="block text-xs font-semibold text-slate-700"
              >
                Language
              </label>
              <select
                id="modal-language"
                value={languageMode}
                onChange={(e) => setLanguageMode(e.target.value as LanguageMode)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                {Object.entries(LANGUAGE_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="modal-content"
                className="block text-xs font-semibold text-slate-700"
              >
                Transcript Content
              </label>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!content.trim()}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-40"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Text
                  </>
                )}
              </button>
            </div>
            <textarea
              id="modal-content"
              rows={8}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write or edit Hindi / English transcript text..."
              className="mt-1.5 w-full rounded-xl border border-slate-200 p-3.5 text-sm leading-relaxed text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            {transcript && onDelete ? (
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  confirmDelete
                    ? "bg-rose-600 text-white hover:bg-rose-700"
                    : "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting
                  ? "Deleting..."
                  : confirmDelete
                    ? "Click again to confirm delete"
                    : "Delete"}
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-blue-700 hover:to-violet-700 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {saving
                  ? "Saving..."
                  : transcript
                    ? "Save Changes"
                    : "Create Transcript"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
