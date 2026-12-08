import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Mic,
  RotateCcw,
  Save,
  Square,
} from "lucide-react";
import { updateTranscript, createTranscript } from "../services/api";
import {
  LiveAudioStreamer,
  type StreamConnectionState,
} from "../services/audioStreamer";
import {
  LANGUAGE_LABELS,
  type LanguageMode,
  type Transcript,
} from "../types/transcript";
import { formatTimer } from "../utils/format";
import { WaveformVisualizer } from "./WaveformVisualizer";

interface LiveRecorderViewProps {
  onTranscriptSaved: (transcript: Transcript, message: string) => void;
  onOpenHistory: () => void;
}

const DEFAULT_BARS = new Array(28).fill(0.08);

const STATE_BADGES: Record<
  StreamConnectionState,
  { label: string; className: string }
> = {
  idle: { label: "Ready", className: "bg-slate-100 text-slate-700" },
  requesting_mic: {
    label: "Requesting Mic...",
    className: "bg-amber-50 text-amber-700",
  },
  connecting: {
    label: "Connecting Gemini...",
    className: "bg-blue-50 text-blue-700",
  },
  recording: {
    label: "Live Streaming",
    className: "bg-emerald-50 text-emerald-700",
  },
  stopping: {
    label: "Finalizing...",
    className: "bg-violet-50 text-violet-700",
  },
  error: { label: "Error", className: "bg-rose-50 text-rose-700" },
};

export const LiveRecorderView: React.FC<LiveRecorderViewProps> = ({
  onTranscriptSaved,
  onOpenHistory,
}) => {
  const [connectionState, setConnectionState] =
    useState<StreamConnectionState>("idle");
  const [title, setTitle] = useState("Live Hinglish Session");
  const [languageMode, setLanguageMode] = useState<LanguageMode>("hi-en");
  const [activeTranscriptId, setActiveTranscriptId] = useState<string | null>(
    null
  );
  const [modelName, setModelName] = useState<string>(
    "gemini-3.5-transcribe-live"
  );
  const [finalText, setFinalText] = useState("");
  const [partialText, setPartialText] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(DEFAULT_BARS);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const streamerRef = useRef<LiveAudioStreamer | null>(null);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);

  const isRecording = connectionState === "recording";
  const isBusy =
    connectionState === "requesting_mic" ||
    connectionState === "connecting" ||
    connectionState === "stopping";

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      if (streamerRef.current) {
        void streamerRef.current.stop(elapsedRef.current);
      }
    };
  }, []);

  const stopTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleStart = async () => {
    setErrorMessage(null);
    setFinalText("");
    setPartialText("");
    setActiveTranscriptId(null);
    setElapsedSeconds(0);
    elapsedRef.current = 0;

    const streamer = new LiveAudioStreamer({
      onStateChange: (nextState) => {
        setConnectionState(nextState);
        if (nextState === "recording") {
          stopTimer();
          timerRef.current = window.setInterval(() => {
            elapsedRef.current += 1;
            setElapsedSeconds(elapsedRef.current);
          }, 1000);
        } else if (nextState === "idle" || nextState === "error") {
          stopTimer();
        }
      },
      onReady: ({ transcriptId, model }) => {
        setActiveTranscriptId(transcriptId);
        setModelName(model);
      },
      onTranscript: ({ isFinal, partialText: partial, fullText }) => {
        if (isFinal) {
          setFinalText(fullText);
          setPartialText("");
        } else {
          // Display committed portion + live in-progress segment cleanly
          const trimmedPartial = partial.trim();
          if (trimmedPartial && fullText.endsWith(trimmedPartial)) {
            const committed = fullText
              .slice(0, fullText.length - trimmedPartial.length)
              .trim();
            setFinalText(committed);
            setPartialText(trimmedPartial);
          } else {
            setFinalText(fullText);
            setPartialText(trimmedPartial);
          }
        }
      },
      onStopped: ({ transcriptId, fullText, durationSeconds }) => {
        setActiveTranscriptId(transcriptId);
        setFinalText(fullText);
        setPartialText("");
        setElapsedSeconds(durationSeconds);
        elapsedRef.current = durationSeconds;
      },
      onAudioLevels: (nextLevels) => {
        setLevels(nextLevels);
      },
      onError: (msg) => {
        setErrorMessage(msg);
      },
    });

    streamerRef.current = streamer;
    try {
      await streamer.start({
        languageMode,
        title: title.trim() || undefined,
      });
    } catch {
      // Error state is already handled via callbacks
    }
  };

  const handleStop = async () => {
    stopTimer();
    const streamer = streamerRef.current;
    if (!streamer) return;
    await streamer.stop(elapsedRef.current);
    streamerRef.current = null;
  };

  const handleSave = async () => {
    const combinedText = [finalText.trim(), partialText.trim()]
      .filter(Boolean)
      .join(" ")
      .trim();

    if (!combinedText && !activeTranscriptId) {
      setErrorMessage("Record or enter some transcript text before saving.");
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    try {
      let saved: Transcript;
      if (activeTranscriptId) {
        saved = await updateTranscript(activeTranscriptId, {
          title: title.trim() || "Live Hinglish Session",
          content: combinedText,
          language_mode: languageMode,
          duration_seconds: elapsedSeconds,
        });
      } else {
        saved = await createTranscript({
          title: title.trim() || "Live Hinglish Session",
          content: combinedText,
          language_mode: languageMode,
          source: "live",
          duration_seconds: elapsedSeconds,
        });
        setActiveTranscriptId(saved.id);
      }
      onTranscriptSaved(saved, "Transcript saved to PostgreSQL.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to save transcript."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    if (isRecording || isBusy) return;
    setFinalText("");
    setPartialText("");
    setActiveTranscriptId(null);
    setElapsedSeconds(0);
    elapsedRef.current = 0;
    setErrorMessage(null);
    setConnectionState("idle");
  };

  const handleCopy = async () => {
    const combined = [finalText.trim(), partialText.trim()]
      .filter(Boolean)
      .join(" ");
    if (!combined) return;
    await navigator.clipboard.writeText(combined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const badge = STATE_BADGES[connectionState];
  const hasContent = Boolean(finalText.trim() || partialText.trim());

  return (
    <div className="space-y-6">
      {/* Studio Controls Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900">
                Live Transcription Studio
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {isRecording && (
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                )}
                {badge.label}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Model: <span className="font-medium text-slate-700">{modelName}</span>{" "}
              · 16 kHz Mono PCM · Auto-persisted to PostgreSQL
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-sm font-semibold text-slate-800">
              {formatTimer(elapsedSeconds)}
            </div>
            {!isRecording ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleStart}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-elevated transition hover:from-blue-700 hover:to-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Mic className="h-4 w-4" />
                {isBusy ? "Connecting..." : "Start Recording"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Recording
              </button>
            )}
          </div>
        </div>

        {/* Session Metadata Inputs */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="session-title"
              className="block text-xs font-semibold text-slate-700"
            >
              Session Title
            </label>
            <input
              id="session-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (isRecording) {
                  streamerRef.current?.updateTitle(e.target.value);
                }
              }}
              placeholder="e.g., Client Sync – Hindi & English"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label
              htmlFor="language-mode"
              className="block text-xs font-semibold text-slate-700"
            >
              Language Mode
            </label>
            <select
              id="language-mode"
              value={languageMode}
              disabled={isRecording || isBusy}
              onChange={(e) => setLanguageMode(e.target.value as LanguageMode)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            >
              {Object.entries(LANGUAGE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Animated Audio Waveform */}
        <div className="mt-5">
          <WaveformVisualizer levels={levels} isActive={isRecording} />
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}
      </section>

      {/* Live + Final Transcript Output Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live Transcript Output
            </h2>
            <p className="text-xs text-slate-500">
              Incremental speech updates appear in violet; finalized turns commit in navy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!hasContent}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReset}
              disabled={isRecording || isBusy || !hasContent}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isRecording || isBusy || (!hasContent && !activeTranscriptId)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? "Saving..." : "Save Transcript"}
            </button>
          </div>
        </div>

        <div className="mt-4 min-h-[220px] rounded-xl border border-slate-200/70 bg-slate-50/50 p-5 text-base leading-relaxed">
          {!hasContent ? (
            <div className="flex h-44 flex-col items-center justify-center text-center text-sm text-slate-400">
              {isRecording ? (
                <p className="font-medium text-blue-600">
                  Listening… speak naturally in Hindi, English, or Hinglish.
                </p>
              ) : (
                <p>
                  Click <strong className="text-slate-600">Start Recording</strong>{" "}
                  above and speak into your microphone.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3 whitespace-pre-wrap break-words">
              {finalText && (
                <span className="text-slate-900">{finalText} </span>
              )}
              {partialText && (
                <span className="rounded bg-violet-50 px-1.5 py-0.5 text-violet-700">
                  {partialText}
                </span>
              )}
            </div>
          )}
        </div>

        {activeTranscriptId && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Session ID:{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                {activeTranscriptId}
              </code>
            </span>
            <button
              type="button"
              onClick={onOpenHistory}
              className="font-semibold text-blue-600 hover:text-blue-700"
            >
              View in History →
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
