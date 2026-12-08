import asyncio
import uuid
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from google.genai import _live_converters as lc
from google.genai import types

from app.main import app
from app.models import Transcript
from app.routers.ws_transcribe import get_gemini_service, get_ws_session_factory
from app.services.gemini_live import (
    PCM_MIME_TYPE,
    GeminiConfigurationError,
    GeminiLiveService,
    GeminiSessionError,
    TranscriptAccumulator,
    build_live_connect_config,
    extract_input_transcription,
)
from tests.test_api import FakeAsyncSession


def _make_server_message(
    *,
    input_text: str | None = None,
    input_finished: bool | None = None,
    turn_complete: bool | None = None,
    model_turn_text: str | None = None,
) -> types.LiveServerMessage:
    input_tx = (
        types.Transcription(text=input_text, finished=input_finished)
        if input_text is not None or input_finished is not None
        else None
    )
    model_turn = (
        types.Content(role="model", parts=[types.Part(text=model_turn_text)])
        if model_turn_text is not None
        else None
    )
    return types.LiveServerMessage(
        server_content=types.LiveServerContent(
            input_transcription=input_tx,
            turn_complete=turn_complete,
            model_turn=model_turn,
        )
    )


class FakeGeminiLiveSession:
    """In-memory bidirectional fake mimicking google.genai.live.AsyncSession."""

    def __init__(self, script_on_audio=None, fail_on_receive: bool = False) -> None:
        self.sent_audio_blobs: list[types.Blob] = []
        self.audio_stream_ended = False
        self.closed = False
        self.fail_on_receive = fail_on_receive
        self._script_on_audio = script_on_audio or []
        self._incoming_queue: asyncio.Queue[types.LiveServerMessage | None] = asyncio.Queue()
        self._audio_chunks_received = 0

    async def send_realtime_input(
        self,
        *,
        audio: types.Blob | None = None,
        audio_stream_end: bool | None = None,
        **_kwargs,
    ) -> None:
        if audio is not None:
            self.sent_audio_blobs.append(audio)
            if self._audio_chunks_received < len(self._script_on_audio):
                for msg in self._script_on_audio[self._audio_chunks_received]:
                    await self._incoming_queue.put(msg)
            self._audio_chunks_received += 1
        if audio_stream_end:
            self.audio_stream_ended = True
            await self._incoming_queue.put(None)

    async def receive(self):
        if self.fail_on_receive:
            raise RuntimeError("Simulated Gemini WebSocket failure")
        while True:
            msg = await self._incoming_queue.get()
            if msg is None:
                break
            yield msg
            if msg.server_content and msg.server_content.turn_complete:
                break


class FakeGeminiClient:
    def __init__(self, session: FakeGeminiLiveSession, fail_connect: bool = False) -> None:
        self.session = session
        self.fail_connect = fail_connect
        self.connect_calls: list[tuple[str, types.LiveConnectConfig]] = []
        self.aio = SimpleNamespace(live=SimpleNamespace(connect=self.connect))

    @asynccontextmanager
    async def connect(self, *, model: str, config: types.LiveConnectConfig):
        self.connect_calls.append((model, config))
        if self.fail_connect:
            raise RuntimeError("Connection refused")
        try:
            yield self.session
        finally:
            self.session.closed = True


def test_build_live_connect_config_is_mldev_compatible():
    config = build_live_connect_config("hi-en")
    assert config.response_modalities == [types.Modality.TEXT]
    assert config.input_audio_transcription is not None
    assert config.input_audio_transcription.language_codes is None

    # Verify google-genai mldev converter accepts this config without raising ValueError
    parent: dict = {}
    lc._LiveConnectConfig_to_mldev(None, config.model_dump(exclude_none=True), parent)
    assert "inputAudioTranscription" in parent["setup"]
    assert parent["setup"]["generationConfig"]["responseModalities"] == ["TEXT"]


def test_extract_input_transcription_ignores_model_turn():
    # Only model_turn present -> must return empty text
    model_only = _make_server_message(model_turn_text="Should never be treated as transcript")
    text, ended = extract_input_transcription(model_only)
    assert text == ""
    assert ended is False

    # input_transcription present alongside model_turn -> only input_transcription is read
    mixed = _make_server_message(
        input_text="Namaste world",
        input_finished=True,
        model_turn_text="Ignored model reply",
    )
    text, ended = extract_input_transcription(mixed)
    assert text == "Namaste world"
    assert ended is True


def test_transcript_accumulator_multi_turn_and_flush():
    acc = TranscriptAccumulator()
    events_1 = acc.apply_transcription("Aaj hum ", False)
    assert len(events_1) == 1
    assert events_1[0].is_final is False
    assert events_1[0].partial_text == "Aaj hum"
    assert events_1[0].full_text == "Aaj hum"

    events_2 = acc.apply_transcription("testing kar rahe hain.", True)
    assert [e.is_final for e in events_2] == [False, True]
    assert events_2[-1].full_text == "Aaj hum testing kar rahe hain."

    acc.apply_transcription("Next sentence partial", False)
    flushed = acc.flush()
    assert flushed is not None
    assert flushed.is_final is True
    assert flushed.full_text == "Aaj hum testing kar rahe hain. Next sentence partial"


def test_gemini_service_validates_key_and_streams_audio():
    unconfigured = GeminiLiveService(api_key="")
    with pytest.raises(GeminiConfigurationError):
        unconfigured.validate_configuration()

    placeholder = GeminiLiveService(api_key="your_gemini_api_key_here")
    with pytest.raises(GeminiConfigurationError):
        placeholder.validate_configuration()

    fake_session = FakeGeminiLiveSession()
    fake_client = FakeGeminiClient(fake_session)
    service = GeminiLiveService(
        api_key="fake-secret-key",
        model="gemini-3.5-transcribe-live",
        client_factory=lambda _key: fake_client,
    )

    async def exercise():
        async with service.open_session("hi-en") as session:
            await service.send_audio(session, b"\x01\x00" * 1600)
            await service.end_audio(session)

    asyncio.run(exercise())
    assert fake_client.connect_calls[0][0] == "gemini-3.5-transcribe-live"
    assert len(fake_session.sent_audio_blobs) == 1
    assert fake_session.sent_audio_blobs[0].mime_type == PCM_MIME_TYPE
    assert fake_session.audio_stream_ended is True
    assert fake_session.closed is True


def test_gemini_service_wraps_connection_error_without_secret_leak():
    fake_session = FakeGeminiLiveSession()
    fake_client = FakeGeminiClient(fake_session, fail_connect=True)
    secret = "super-secret-api-key-123"
    service = GeminiLiveService(
        api_key=secret,
        model="gemini-3.5-transcribe-live",
        client_factory=lambda _key: fake_client,
    )

    async def exercise():
        async with service.open_session("hi-en"):
            pass

    with pytest.raises(GeminiSessionError) as exc_info:
        asyncio.run(exercise())
    assert secret not in str(exc_info.value)


def _make_fake_session_factory(store: dict[uuid.UUID, Transcript]):
    @asynccontextmanager
    async def factory():
        yield FakeAsyncSession(store)

    return factory


def test_ws_transcribe_unconfigured_gemini_returns_error():
    store: dict[uuid.UUID, Transcript] = {}
    app.dependency_overrides[get_gemini_service] = lambda: GeminiLiveService(api_key="")
    app.dependency_overrides[get_ws_session_factory] = lambda: _make_fake_session_factory(store)

    try:
        with TestClient(app) as client:
            with client.websocket_connect("/ws/transcribe") as ws:
                msg = ws.receive_json()
                assert msg["type"] == "error"
                assert msg["code"] == "gemini_not_configured"
    finally:
        app.dependency_overrides.clear()


def test_ws_transcribe_full_streaming_and_persistence():
    store: dict[uuid.UUID, Transcript] = {}
    fake_session = FakeGeminiLiveSession(
        script_on_audio=[
            [
                _make_server_message(
                    input_text="Aaj hum ",
                    input_finished=False,
                    model_turn_text="IGNORE MODEL TURN",
                ),
            ],
            [
                _make_server_message(
                    input_text="VoxFlow test kar rahe hain.",
                    input_finished=True,
                    turn_complete=True,
                ),
            ],
        ]
    )
    fake_client = FakeGeminiClient(fake_session)
    service = GeminiLiveService(
        api_key="test-key",
        model="gemini-3.5-transcribe-live",
        client_factory=lambda _key: fake_client,
    )

    app.dependency_overrides[get_gemini_service] = lambda: service
    app.dependency_overrides[get_ws_session_factory] = lambda: _make_fake_session_factory(store)

    try:
        with TestClient(app) as client:
            with client.websocket_connect(
                "/ws/transcribe?language_mode=hi-en&title=Hinglish%20Standup"
            ) as ws:
                ready = ws.receive_json()
                assert ready["type"] == "ready"
                assert ready["model"] == "gemini-3.5-transcribe-live"
                transcript_id = uuid.UUID(ready["transcript_id"])

                # Ping check
                ws.send_json({"type": "ping"})
                assert ws.receive_json() == {"type": "pong"}

                # Send two 16kHz PCM audio chunks
                ws.send_bytes(b"\x01\x00" * 1600)
                partial_msg = ws.receive_json()
                assert partial_msg["type"] == "transcript"
                assert partial_msg["is_final"] is False
                assert partial_msg["delta"] == "Aaj hum "
                assert partial_msg["full_text"] == "Aaj hum"

                ws.send_bytes(b"\x02\x00" * 1600)
                tx_chunk = ws.receive_json()
                assert tx_chunk["delta"] == "VoxFlow test kar rahe hain."
                tx_final = ws.receive_json()
                assert tx_final["is_final"] is True
                assert tx_final["full_text"] == "Aaj hum VoxFlow test kar rahe hain."

                # Verify DB was updated during recording
                assert store[transcript_id].content == "Aaj hum VoxFlow test kar rahe hain."

                # Stop recording with duration
                ws.send_json({"type": "stop", "duration_seconds": 18})
                stopped = ws.receive_json()
                assert stopped["type"] == "stopped"
                assert stopped["transcript_id"] == str(transcript_id)
                assert stopped["full_text"] == "Aaj hum VoxFlow test kar rahe hain."
                assert stopped["duration_seconds"] == 18

        assert fake_session.closed is True
        assert fake_session.audio_stream_ended is True
        assert len(fake_session.sent_audio_blobs) == 2
        assert fake_session.sent_audio_blobs[0].mime_type == PCM_MIME_TYPE

        saved = store[transcript_id]
        assert saved.title == "Hinglish Standup"
        assert saved.source == "live"
        assert saved.language_mode == "hi-en"
        assert saved.content == "Aaj hum VoxFlow test kar rahe hain."
        assert saved.duration_seconds == 18
    finally:
        app.dependency_overrides.clear()


def test_ws_transcribe_disconnect_flushes_partial_and_closes_gemini():
    store: dict[uuid.UUID, Transcript] = {}
    fake_session = FakeGeminiLiveSession(
        script_on_audio=[
            [_make_server_message(input_text="Partial speech before drop", input_finished=False)]
        ]
    )
    fake_client = FakeGeminiClient(fake_session)
    service = GeminiLiveService(
        api_key="test-key",
        model="gemini-3.5-transcribe-live",
        client_factory=lambda _key: fake_client,
    )

    app.dependency_overrides[get_gemini_service] = lambda: service
    app.dependency_overrides[get_ws_session_factory] = lambda: _make_fake_session_factory(store)

    try:
        with TestClient(app) as client:
            with client.websocket_connect("/ws/transcribe") as ws:
                ready = ws.receive_json()
                transcript_id = uuid.UUID(ready["transcript_id"])
                ws.send_bytes(b"\x01\x00" * 800)
                partial = ws.receive_json()
                assert partial["partial_text"] == "Partial speech before drop"
                # Disconnect abruptly without sending "stop"

        assert fake_session.closed is True
        assert store[transcript_id].content == "Partial speech before drop"
    finally:
        app.dependency_overrides.clear()


def test_ws_transcribe_handles_gemini_stream_error_safely():
    store: dict[uuid.UUID, Transcript] = {}
    fake_session = FakeGeminiLiveSession(fail_on_receive=True)
    fake_client = FakeGeminiClient(fake_session)
    service = GeminiLiveService(
        api_key="super-secret-do-not-leak",
        model="gemini-3.5-transcribe-live",
        client_factory=lambda _key: fake_client,
    )

    app.dependency_overrides[get_gemini_service] = lambda: service
    app.dependency_overrides[get_ws_session_factory] = lambda: _make_fake_session_factory(store)

    try:
        with TestClient(app) as client:
            with client.websocket_connect("/ws/transcribe") as ws:
                ready = ws.receive_json()
                assert ready["type"] == "ready"
                err = ws.receive_json()
                assert err["type"] == "error"
                assert err["code"] == "gemini_session_error"
                assert "super-secret-do-not-leak" not in str(err)
        assert fake_session.closed is True
    finally:
        app.dependency_overrides.clear()


def test_ws_transcribe_supports_multiple_speech_turns():
    store: dict[uuid.UUID, Transcript] = {}
    fake_session = FakeGeminiLiveSession(
        script_on_audio=[
            [_make_server_message(input_text="First sentence.", input_finished=True, turn_complete=True)],
            [_make_server_message(input_text="Second sentence.", input_finished=True, turn_complete=True)],
        ]
    )
    fake_client = FakeGeminiClient(fake_session)
    service = GeminiLiveService(
        api_key="test-key",
        model="gemini-3.5-transcribe-live",
        client_factory=lambda _key: fake_client,
    )

    app.dependency_overrides[get_gemini_service] = lambda: service
    app.dependency_overrides[get_ws_session_factory] = lambda: _make_fake_session_factory(store)

    try:
        with TestClient(app) as client:
            with client.websocket_connect("/ws/transcribe?language_mode=hi-en") as ws:
                ready = ws.receive_json()
                transcript_id = uuid.UUID(ready["transcript_id"])

                ws.send_bytes(b"\x01\x00" * 1600)
                _t1_partial = ws.receive_json()
                t1_final = ws.receive_json()
                assert t1_final["is_final"] is True
                assert t1_final["full_text"] == "First sentence."

                # Second speech turn after turn_complete=True on the first turn
                ws.send_bytes(b"\x02\x00" * 1600)
                _t2_partial = ws.receive_json()
                t2_final = ws.receive_json()
                assert t2_final["is_final"] is True
                assert t2_final["full_text"] == "First sentence. Second sentence."

                ws.send_json({"type": "stop", "duration_seconds": 10})
                stopped = ws.receive_json()
                assert stopped["full_text"] == "First sentence. Second sentence."

        assert store[transcript_id].content == "First sentence. Second sentence."
    finally:
        app.dependency_overrides.clear()
