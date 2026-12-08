import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AudioLines,
  History,
  LayoutDashboard,
  Mic,
} from "lucide-react";
import { DashboardView } from "./components/DashboardView";
import { HistoryView } from "./components/HistoryView";
import { LiveRecorderView } from "./components/LiveRecorderView";
import { TranscriptModal } from "./components/TranscriptModal";
import {
  createTranscript,
  deleteTranscript,
  fetchHealth,
  listTranscripts,
  updateTranscript,
} from "./services/api";
import type {
  HealthResponse,
  LanguageMode,
  Transcript,
} from "./types/transcript";

type ActiveTab = "dashboard" | "live" | "history";

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTranscript, setEditingTranscript] = useState<Transcript | null>(
    null
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3000);
  }, []);

  const refreshTranscripts = useCallback(async (query = searchQuery) => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const response = await listTranscripts(query, 100, 0);
      setTranscripts(response.items);
      setTotalCount(response.total);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "Unable to reach the VoxFlow backend API."
      );
    } finally {
      setLoading(false);
    }
  }, [searchQuery]);

  useEffect(() => {
    void fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshTranscripts(searchQuery);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery, refreshTranscripts]);

  const handleOpenCreateModal = () => {
    setEditingTranscript(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (transcript: Transcript) => {
    setEditingTranscript(transcript);
    setModalOpen(true);
  };

  const handleSaveModal = async (data: {
    id?: string;
    title: string;
    content: string;
    language_mode: LanguageMode;
  }) => {
    if (data.id) {
      await updateTranscript(data.id, {
        title: data.title,
        content: data.content,
        language_mode: data.language_mode,
      });
      showToast("Transcript updated.");
    } else {
      await createTranscript({
        title: data.title,
        content: data.content,
        language_mode: data.language_mode,
        source: "manual",
        duration_seconds: 0,
      });
      showToast("Transcript created.");
    }
    await refreshTranscripts(searchQuery);
  };

  const handleDelete = async (id: string) => {
    await deleteTranscript(id);
    showToast("Transcript deleted.");
    await refreshTranscripts(searchQuery);
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "live", label: "Live Transcription", icon: Mic },
    { id: "history", label: "History", icon: History, badge: totalCount },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-sm">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900">
                VoxFlow <span className="text-blue-600">AI</span>
              </span>
              <p className="hidden text-[11px] text-slate-500 sm:block">
                Hindi &amp; English Live Transcription
              </p>
            </div>
          </div>

          <nav className="hidden items-center gap-1 rounded-xl bg-slate-100/80 p-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-white text-blue-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                  {typeof item.badge === "number" && (
                    <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                health?.status === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-slate-50 text-slate-600"
              }`}
            >
              <Activity className="h-3 w-3" />
              {health?.status === "ok" ? "DB Connected" : "API Ready"}
            </span>
          </div>
        </div>

        {/* Mobile Tab Strip */}
        <div className="flex border-t border-slate-100 px-4 py-2 md:hidden">
          <div className="grid w-full grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-white text-blue-700 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {errorBanner && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
          >
            {errorBanner}
          </div>
        )}

        {activeTab === "dashboard" && (
          <DashboardView
            transcripts={transcripts}
            totalCount={totalCount}
            loading={loading}
            onStartRecording={() => setActiveTab("live")}
            onCreateManual={handleOpenCreateModal}
            onOpenTranscript={handleOpenEditModal}
            onViewAllHistory={() => setActiveTab("history")}
          />
        )}

        {activeTab === "live" && (
          <LiveRecorderView
            onTranscriptSaved={(_saved, msg) => {
              showToast(msg);
              void refreshTranscripts(searchQuery);
            }}
            onOpenHistory={() => {
              void refreshTranscripts(searchQuery);
              setActiveTab("history");
            }}
          />
        )}

        {activeTab === "history" && (
          <HistoryView
            transcripts={transcripts}
            loading={loading}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onOpenTranscript={handleOpenEditModal}
            onCreateManual={handleOpenCreateModal}
            onStartRecording={() => setActiveTab("live")}
            onDeleteTranscript={handleDelete}
          />
        )}
      </main>

      <TranscriptModal
        isOpen={modalOpen}
        transcript={editingTranscript}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveModal}
        onDelete={handleDelete}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
