import { API_BASE_URL } from "./api";
import type { LanguageMode, WsServerMessage } from "../types/transcript";

function resolveWebSocketBaseUrl(rawWsUrl: string | undefined): string {
  const trimmed = (rawWsUrl ?? "").trim().replace(/^["']|["']$/g, "");
  const source = trimmed || API_BASE_URL;
  return source
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://")
    .replace(/\/+$/, "");
}

const WS_BASE_URL = resolveWebSocketBaseUrl(
  import.meta.env.VITE_WS_URL as string | undefined
);

export type StreamConnectionState =
  | "idle"
  | "requesting_mic"
  | "connecting"
  | "recording"
  | "stopping"
  | "error";

export interface LiveStreamerCallbacks {
  onStateChange: (state: StreamConnectionState) => void;
  onReady: (payload: { transcriptId: string; model: string }) => void;
  onTranscript: (payload: {
    transcriptId: string;
    isFinal: boolean;
    delta: string;
    partialText: string;
    fullText: string;
  }) => void;
  onStopped: (payload: {
    transcriptId: string;
    fullText: string;
    durationSeconds: number;
  }) => void;
  onAudioLevels: (levels: number[]) => void;
  onError: (message: string) => void;
}

const WAVEFORM_BAR_COUNT = 28;

export class LiveAudioStreamer {
  private callbacks: LiveStreamerCallbacks;
  private ws: WebSocket | null = null;
  private mediaStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private pingTimer: number | null = null;
  private isStopping = false;
  private stopResolver: (() => void) | null = null;

  constructor(callbacks: LiveStreamerCallbacks) {
    this.callbacks = callbacks;
  }

  async start(options: {
    languageMode: LanguageMode;
    title?: string;
    transcriptId?: string;
  }): Promise<void> {
    this.isStopping = false;
    this.callbacks.onStateChange("requesting_mic");

    if (!window.isSecureContext) {
      const msg = "Microphone access requires HTTPS or localhost.";
      this.callbacks.onStateChange("error");
      this.callbacks.onError(msg);
      throw new Error(msg);
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = "Your browser does not support microphone capture.";
      this.callbacks.onStateChange("error");
      this.callbacks.onError(msg);
      throw new Error(msg);
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const msg = this.formatMicError(err);
      this.callbacks.onStateChange("error");
      this.callbacks.onError(msg);
      throw new Error(msg);
    }

    this.mediaStream = stream;
    this.callbacks.onStateChange("connecting");

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioContext = new AudioCtx();
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }
      this.audioContext = audioContext;

      if (!audioContext.audioWorklet) {
        throw new Error("AudioWorklet is not supported in this browser.");
      }

      await audioContext.audioWorklet.addModule("/pcm-processor.js");

      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      this.analyser = analyser;

      const worklet = new AudioWorkletNode(audioContext, "pcm-processor");
      this.workletNode = worklet;

      // Silent gain node keeps AudioWorklet graph active without echoing mic to speakers
      const muteGain = audioContext.createGain();
      muteGain.gain.value = 0;

      source.connect(analyser);
      source.connect(worklet);
      worklet.connect(muteGain);
      muteGain.connect(audioContext.destination);

      await this.connectWebSocket(options);
      this.startWaveformLoop();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to start live transcription.";
      await this.cleanupResources();
      this.callbacks.onStateChange("error");
      this.callbacks.onError(msg);
      throw err;
    }
  }

  private connectWebSocket(options: {
    languageMode: LanguageMode;
    title?: string;
    transcriptId?: string;
  }): Promise<void> {
    return new Promise((resolve, reject) => {
      const params = new URLSearchParams({
        language_mode: options.languageMode,
      });
      if (options.title?.trim()) {
        params.set("title", options.title.trim());
      }
      if (options.transcriptId) {
        params.set("transcript_id", options.transcriptId);
      }

      const wsUrl = `${WS_BASE_URL}/ws/transcribe?${params.toString()}`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      let settled = false;

      ws.onopen = () => {
        if (this.workletNode) {
          this.workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
            if (ws.readyState === WebSocket.OPEN && !this.isStopping) {
              ws.send(event.data);
            }
          };
        }

        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 20_000);
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        let data: WsServerMessage;
        try {
          data = JSON.parse(event.data) as WsServerMessage;
        } catch {
          return;
        }

        if (data.type === "ready") {
          this.callbacks.onReady({
            transcriptId: data.transcript_id,
            model: data.model,
          });
          this.callbacks.onStateChange("recording");
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }

        if (data.type === "transcript") {
          this.callbacks.onTranscript({
            transcriptId: data.transcript_id,
            isFinal: data.is_final,
            delta: data.delta,
            partialText: data.partial_text,
            fullText: data.full_text,
          });
          return;
        }

        if (data.type === "stopped") {
          this.callbacks.onStopped({
            transcriptId: data.transcript_id,
            fullText: data.full_text,
            durationSeconds: data.duration_seconds,
          });
          this.stopResolver?.();
          this.stopResolver = null;
          return;
        }

        if (data.type === "error") {
          const message = data.detail || "Transcription service error.";
          this.callbacks.onError(message);
          if (!settled) {
            settled = true;
            reject(new Error(message));
          } else {
            this.callbacks.onStateChange("error");
          }
        }
      };

      ws.onerror = () => {
        const message = "WebSocket connection to transcription server failed.";
        if (!settled) {
          settled = true;
          reject(new Error(message));
        } else if (!this.isStopping) {
          this.callbacks.onError(message);
          this.callbacks.onStateChange("error");
        }
      };

      ws.onclose = (event) => {
        if (!settled) {
          settled = true;
          reject(new Error("Transcription connection closed before becoming ready."));
          return;
        }
        this.stopResolver?.();
        this.stopResolver = null;
        if (!this.isStopping && event.code !== 1000) {
          this.callbacks.onError("Connection to transcription server was lost.");
          this.callbacks.onStateChange("error");
          void this.cleanupResources();
        }
      };
    });
  }

  updateTitle(title: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && title.trim()) {
      this.ws.send(JSON.stringify({ type: "update_title", title: title.trim() }));
    }
  }

  async stop(durationSeconds: number): Promise<void> {
    if (this.isStopping) {
      return;
    }
    this.isStopping = true;
    this.callbacks.onStateChange("stopping");

    // Stop streaming new audio immediately
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const waitForStopped = new Promise<void>((resolve) => {
        this.stopResolver = resolve;
        window.setTimeout(resolve, 2500);
      });

      this.ws.send(
        JSON.stringify({
          type: "stop",
          duration_seconds: Math.max(0, Math.round(durationSeconds)),
        })
      );
      await waitForStopped;
    }

    await this.cleanupResources();
    this.callbacks.onStateChange("idle");
  }

  private startWaveformLoop(): void {
    const analyser = this.analyser;
    if (!analyser) return;

    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!this.analyser || this.isStopping) {
        return;
      }
      analyser.getByteFrequencyData(freqData);
      const bars: number[] = [];
      const step = Math.max(1, Math.floor(freqData.length / WAVEFORM_BAR_COUNT));
      for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
        const idx = Math.min(freqData.length - 1, (i * step) % freqData.length);
        const normalized = freqData[idx] / 255;
        bars.push(Math.max(0.08, Math.min(1, normalized)));
      }
      this.callbacks.onAudioLevels(bars);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private async cleanupResources(): Promise<void> {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    if (this.audioContext) {
      try {
        await this.audioContext.close();
      } catch {
        // Ignore already-closed AudioContext
      }
      this.audioContext = null;
    }
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
        this.ws.close(1000);
      }
      this.ws = null;
    }
    this.callbacks.onAudioLevels(new Array(WAVEFORM_BAR_COUNT).fill(0.08));
  }

  private formatMicError(err: unknown): string {
    if (err instanceof DOMException) {
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        return "Microphone permission denied. Please allow microphone access in your browser settings.";
      }
      if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        return "No microphone was found. Connect an audio input device and try again.";
      }
      if (err.name === "NotReadableError" || err.name === "TrackStartError") {
        return "Microphone is currently in use by another application.";
      }
    }
    return "Unable to access microphone. Please check your browser audio permissions.";
  }
}
