import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, Literal

from google import genai
from google.genai import types

logger = logging.getLogger(__name__)

PCM_MIME_TYPE = "audio/pcm;rate=16000"

LANGUAGE_INSTRUCTIONS: dict[str, str] = {
    "hi-en": (
        "You are a dedicated real-time speech transcription pipeline. "
        "Transcribe spoken Hindi and English (including Hinglish code-mixed speech) "
        "accurately and verbatim. Do not answer questions or add commentary."
    ),
    "hi": (
        "You are a dedicated real-time speech transcription pipeline. "
        "Transcribe spoken Hindi accurately and verbatim. Do not add commentary."
    ),
    "en": (
        "You are a dedicated real-time speech transcription pipeline. "
        "Transcribe spoken English accurately and verbatim. Do not add commentary."
    ),
    "auto": (
        "You are a dedicated real-time speech transcription pipeline. "
        "Transcribe spoken speech accurately and verbatim. Do not add commentary."
    ),
}


class GeminiConfigurationError(RuntimeError):
    """Raised when Gemini API credentials or model settings are missing/invalid."""


class GeminiSessionError(RuntimeError):
    """Raised when establishing or communicating with a Gemini Live session fails."""


@dataclass(slots=True)
class TranscriptEvent:
    """Normalized incremental or finalized transcription event."""

    is_final: bool
    delta: str
    partial_text: str
    full_text: str


class TranscriptAccumulator:
    """Maintains committed and in-progress transcription segments for a session."""

    def __init__(self, initial_text: str = "") -> None:
        cleaned = initial_text.strip()
        self.committed_segments: list[str] = [cleaned] if cleaned else []
        self.active_segment: str = ""

    @property
    def full_text(self) -> str:
        """Return full transcript combining committed segments and active text."""
        parts = list(self.committed_segments)
        active = self.active_segment.strip()
        if active:
            parts.append(active)
        return " ".join(parts).strip()

    def apply_transcription(
        self,
        text: str,
        is_segment_end: bool,
    ) -> list[TranscriptEvent]:
        """Apply an incoming input_transcription text fragment and turn state."""
        events: list[TranscriptEvent] = []

        if text:
            self.active_segment += text
            events.append(
                TranscriptEvent(
                    is_final=False,
                    delta=text,
                    partial_text=self.active_segment.strip(),
                    full_text=self.full_text,
                )
            )

        if is_segment_end:
            finalized = self.active_segment.strip()
            if finalized:
                self.committed_segments.append(finalized)
                self.active_segment = ""
                events.append(
                    TranscriptEvent(
                        is_final=True,
                        delta="",
                        partial_text="",
                        full_text=self.full_text,
                    )
                )

        return events

    def flush(self) -> TranscriptEvent | None:
        """Commit any remaining active partial text when a session ends."""
        finalized = self.active_segment.strip()
        if not finalized:
            return None
        self.committed_segments.append(finalized)
        self.active_segment = ""
        return TranscriptEvent(
            is_final=True,
            delta="",
            partial_text="",
            full_text=self.full_text,
        )


def build_live_connect_config(language_mode: str = "hi-en") -> types.LiveConnectConfig:
    """Build LiveConnectConfig for Gemini Live input audio transcription.

    Note: In the Gemini API (AI Studio / mldev), AudioTranscriptionConfig must
    omit language_codes (the SDK raises ValueError if language_codes is set).
    """
    instruction = LANGUAGE_INSTRUCTIONS.get(language_mode, LANGUAGE_INSTRUCTIONS["hi-en"])
    return types.LiveConnectConfig(
        response_modalities=[types.Modality.TEXT],
        input_audio_transcription=types.AudioTranscriptionConfig(),
        system_instruction=instruction,
    )


def extract_input_transcription(message: Any) -> tuple[str, bool]:
    """Extract (text, is_segment_end) strictly from server_content.input_transcription.

    Never reads server_content.model_turn as transcription text.
    """
    server_content = getattr(message, "server_content", None)
    if server_content is None:
        return "", False

    input_tx = getattr(server_content, "input_transcription", None)
    text = ""
    tx_finished = False
    if input_tx is not None:
        raw_text = getattr(input_tx, "text", None)
        if isinstance(raw_text, str):
            text = raw_text
        tx_finished = bool(getattr(input_tx, "finished", False))

    turn_complete = bool(getattr(server_content, "turn_complete", False))
    generation_complete = bool(getattr(server_content, "generation_complete", False))
    is_segment_end = tx_finished or turn_complete or generation_complete

    return text, is_segment_end


class GeminiLiveService:
    """Manages real-time bidirectional transcription sessions with Gemini Live API."""

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-3.5-transcribe-live",
        client_factory: Callable[[str], Any] | None = None,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model.strip() or "gemini-3.5-transcribe-live"
        self._client_factory = client_factory or self._default_client_factory

    @property
    def model(self) -> str:
        """Return configured Gemini Live model ID."""
        return self._model

    @staticmethod
    def _default_client_factory(api_key: str) -> genai.Client:
        return genai.Client(
            api_key=api_key,
            http_options={"api_version": "v1beta"},
        )

    def validate_configuration(self) -> None:
        """Validate that a non-placeholder Gemini API key is configured."""
        if not self._api_key or self._api_key == "your_gemini_api_key_here":
            raise GeminiConfigurationError(
                "GEMINI_API_KEY is not configured on the backend."
            )

    @asynccontextmanager
    async def open_session(self, language_mode: str = "hi-en") -> AsyncIterator[Any]:
        """Open and safely close an async Gemini Live transcription session."""
        self.validate_configuration()
        config = build_live_connect_config(language_mode)
        client = self._client_factory(self._api_key)

        logger.info(
            "Opening Gemini Live session (model=%s, language_mode=%s)",
            self._model,
            language_mode,
        )
        try:
            async with client.aio.live.connect(model=self._model, config=config) as session:
                yield session
        except GeminiConfigurationError:
            raise
        except Exception as exc:
            logger.exception("Gemini Live session error (model=%s)", self._model)
            raise GeminiSessionError("Gemini Live transcription session failed.") from exc
        finally:
            logger.info("Closed Gemini Live session (model=%s)", self._model)

    @staticmethod
    async def send_audio(session: Any, pcm_bytes: bytes) -> None:
        """Forward 16kHz 16-bit mono PCM bytes to the Gemini Live session."""
        if not pcm_bytes:
            return
        await session.send_realtime_input(
            audio=types.Blob(data=pcm_bytes, mime_type=PCM_MIME_TYPE)
        )

    @staticmethod
    async def end_audio(session: Any) -> None:
        """Signal end of audio stream to flush pending server transcriptions."""
        try:
            await session.send_realtime_input(audio_stream_end=True)
        except Exception:
            logger.debug("Ignoring error while signaling audio_stream_end.", exc_info=True)
