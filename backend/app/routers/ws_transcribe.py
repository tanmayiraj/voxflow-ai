import asyncio
import json
import logging
import time
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.websockets import WebSocketState

from app.config import get_settings
from app.database import get_session_factory
from app.models import Transcript
from app.schemas import LanguageMode
from app.services.gemini_live import (
    GeminiConfigurationError,
    GeminiLiveService,
    GeminiSessionError,
    TranscriptAccumulator,
    extract_input_transcription,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["websocket-transcription"])

PERSIST_INTERVAL_SECONDS = 2.0
STOP_FLUSH_TIMEOUT_SECONDS = 1.5

SessionFactory = Callable[[], AbstractAsyncContextManager[AsyncSession]]


def get_gemini_service() -> GeminiLiveService:
    """Provide configured GeminiLiveService instance."""
    settings = get_settings()
    return GeminiLiveService(
        api_key=settings.gemini_api_key,
        model=settings.gemini_live_model,
    )


def get_ws_session_factory() -> SessionFactory | None:
    """Provide async SQLAlchemy session factory for WebSocket persistence."""
    return get_session_factory()


def _default_session_title() -> str:
    timestamp = datetime.now(timezone.utc).strftime("%b %d, %H:%M UTC")
    return f"Live Transcript – {timestamp}"


async def _safe_send_json(websocket: WebSocket, payload: dict) -> bool:
    if websocket.client_state != WebSocketState.CONNECTED:
        return False
    try:
        await websocket.send_json(payload)
        return True
    except (WebSocketDisconnect, RuntimeError):
        return False


async def _safe_close(websocket: WebSocket, code: int = 1000) -> None:
    if websocket.client_state == WebSocketState.CONNECTED:
        try:
            await websocket.close(code=code)
        except RuntimeError:
            pass


async def _create_or_load_transcript(
    session_factory: SessionFactory,
    transcript_id: UUID | None,
    title: str | None,
    language_mode: LanguageMode,
) -> tuple[UUID, str] | None:
    async with session_factory() as db:
        if transcript_id is not None:
            result = await db.execute(
                select(Transcript).where(Transcript.id == transcript_id)
            )
            existing = result.scalar_one_or_none()
            if existing is None:
                return None
            return existing.id, existing.content

        clean_title = title.strip() if title and title.strip() else _default_session_title()
        transcript = Transcript(
            title=clean_title,
            content="",
            language_mode=language_mode,
            source="live",
            duration_seconds=0,
        )
        db.add(transcript)
        await db.commit()
        await db.refresh(transcript)
        return transcript.id, transcript.content


async def _persist_transcript(
    session_factory: SessionFactory,
    db_lock: asyncio.Lock,
    transcript_id: UUID,
    *,
    content: str | None = None,
    duration_seconds: int | None = None,
    title: str | None = None,
) -> None:
    async with db_lock:
        async with session_factory() as db:
            result = await db.execute(
                select(Transcript).where(Transcript.id == transcript_id)
            )
            transcript = result.scalar_one_or_none()
            if transcript is None:
                return

            if content is not None:
                transcript.content = content
            if duration_seconds is not None:
                transcript.duration_seconds = max(0, duration_seconds)
            if title is not None and title.strip():
                transcript.title = title.strip()[:255]
            transcript.updated_at = datetime.now(timezone.utc)
            await db.commit()


@router.websocket("/ws/transcribe")
async def websocket_transcribe(
    websocket: WebSocket,
    language_mode: LanguageMode = Query(default="hi-en"),
    title: str | None = Query(default=None, max_length=255),
    transcript_id: UUID | None = Query(default=None),
    gemini_service: GeminiLiveService = Depends(get_gemini_service),
    session_factory: SessionFactory | None = Depends(get_ws_session_factory),
) -> None:
    """Stream 16kHz mono PCM audio to Gemini Live API and persist transcripts."""
    await websocket.accept()

    try:
        gemini_service.validate_configuration()
    except GeminiConfigurationError as exc:
        await _safe_send_json(
            websocket,
            {"type": "error", "code": "gemini_not_configured", "detail": str(exc)},
        )
        await _safe_close(websocket, code=1011)
        return

    if session_factory is None:
        await _safe_send_json(
            websocket,
            {
                "type": "error",
                "code": "database_not_configured",
                "detail": "Database is not configured. Set DATABASE_URL in backend/.env.",
            },
        )
        await _safe_close(websocket, code=1011)
        return

    try:
        record = await _create_or_load_transcript(
            session_factory=session_factory,
            transcript_id=transcript_id,
            title=title,
            language_mode=language_mode,
        )
    except Exception:
        logger.exception("Failed to initialize transcript record for WebSocket session.")
        await _safe_send_json(
            websocket,
            {
                "type": "error",
                "code": "database_error",
                "detail": "Failed to initialize transcript record in database.",
            },
        )
        await _safe_close(websocket, code=1011)
        return

    if record is None:
        await _safe_send_json(
            websocket,
            {
                "type": "error",
                "code": "transcript_not_found",
                "detail": f"Transcript {transcript_id} not found.",
            },
        )
        await _safe_close(websocket, code=1008)
        return

    active_transcript_id, initial_content = record
    accumulator = TranscriptAccumulator(initial_text=initial_content)
    db_lock = asyncio.Lock()
    started_at = time.monotonic()
    last_persisted_content = accumulator.full_text
    last_persist_time = started_at
    client_duration_seconds: int | None = None
    stop_requested = False
    client_disconnected = False

    try:
        async with gemini_service.open_session(language_mode=language_mode) as gemini_session:
            await _safe_send_json(
                websocket,
                {
                    "type": "ready",
                    "transcript_id": str(active_transcript_id),
                    "model": gemini_service.model,
                    "language_mode": language_mode,
                },
            )

            stop_event = asyncio.Event()

            async def receive_from_client() -> None:
                nonlocal client_duration_seconds, stop_requested, client_disconnected
                try:
                    while True:
                        message = await websocket.receive()
                        msg_type = message.get("type")
                        if msg_type == "websocket.disconnect":
                            client_disconnected = True
                            stop_event.set()
                            break

                        audio_bytes = message.get("bytes")
                        if audio_bytes is not None:
                            await gemini_service.send_audio(gemini_session, audio_bytes)
                            continue

                        text_payload = message.get("text")
                        if text_payload is not None:
                            try:
                                command = json.loads(text_payload)
                            except json.JSONDecodeError:
                                await _safe_send_json(
                                    websocket,
                                    {
                                        "type": "error",
                                        "code": "invalid_command",
                                        "detail": "Control frame must be valid JSON.",
                                    },
                                )
                                continue

                            cmd_type = command.get("type")
                            if cmd_type == "ping":
                                await _safe_send_json(websocket, {"type": "pong"})
                            elif cmd_type == "update_title":
                                new_title = command.get("title")
                                if isinstance(new_title, str) and new_title.strip():
                                    await _persist_transcript(
                                        session_factory,
                                        db_lock,
                                        active_transcript_id,
                                        title=new_title,
                                    )
                            elif cmd_type == "stop":
                                raw_duration = command.get("duration_seconds")
                                if isinstance(raw_duration, (int, float)) and raw_duration >= 0:
                                    client_duration_seconds = int(round(raw_duration))
                                stop_requested = True
                                stop_event.set()
                                await gemini_service.end_audio(gemini_session)
                                break
                except WebSocketDisconnect:
                    client_disconnected = True
                    stop_event.set()

            async def receive_from_gemini() -> None:
                nonlocal last_persisted_content, last_persist_time
                # session.receive() returns after each turn_complete; loop to handle multi-turn sessions.
                while True:
                    yielded_in_turn = False
                    async for response in gemini_session.receive():
                        yielded_in_turn = True
                        text, is_segment_end = extract_input_transcription(response)
                        events = accumulator.apply_transcription(text, is_segment_end)
                        for event in events:
                            await _safe_send_json(
                                websocket,
                                {
                                    "type": "transcript",
                                    "transcript_id": str(active_transcript_id),
                                    "is_final": event.is_final,
                                    "delta": event.delta,
                                    "partial_text": event.partial_text,
                                    "full_text": event.full_text,
                                },
                            )

                            now = time.monotonic()
                            content_changed = event.full_text != last_persisted_content
                            should_persist = content_changed and (
                                event.is_final
                                or (now - last_persist_time >= PERSIST_INTERVAL_SECONDS)
                            )
                            if should_persist:
                                await _persist_transcript(
                                    session_factory,
                                    db_lock,
                                    active_transcript_id,
                                    content=event.full_text,
                                    duration_seconds=int(round(now - started_at)),
                                )
                                last_persisted_content = event.full_text
                                last_persist_time = now

                    if stop_event.is_set() or not yielded_in_turn:
                        break

            client_task = asyncio.create_task(receive_from_client())
            gemini_task = asyncio.create_task(receive_from_gemini())

            try:
                done, pending = await asyncio.wait(
                    {client_task, gemini_task},
                    return_when=asyncio.FIRST_COMPLETED,
                )

                if client_task in done and gemini_task in pending:
                    if stop_requested and not client_disconnected:
                        # Give Gemini a short window to deliver trailing transcription events.
                        try:
                            await asyncio.wait_for(
                                gemini_task,
                                timeout=STOP_FLUSH_TIMEOUT_SECONDS,
                            )
                        except asyncio.TimeoutError:
                            gemini_task.cancel()
                            await asyncio.gather(gemini_task, return_exceptions=True)
                    else:
                        gemini_task.cancel()
                        await asyncio.gather(gemini_task, return_exceptions=True)
                elif gemini_task in done and client_task in pending:
                    client_task.cancel()
                    await asyncio.gather(client_task, return_exceptions=True)
                    gemini_exc = gemini_task.exception()
                    if gemini_exc is not None and not isinstance(
                        gemini_exc, asyncio.CancelledError
                    ):
                        raise gemini_exc

                # Propagate client_task unexpected errors if any
                if client_task.done() and not client_task.cancelled():
                    client_exc = client_task.exception()
                    if client_exc is not None:
                        raise client_exc
            finally:
                for task in (client_task, gemini_task):
                    if not task.done():
                        task.cancel()
                        await asyncio.gather(task, return_exceptions=True)

    except GeminiSessionError as exc:
        await _safe_send_json(
            websocket,
            {"type": "error", "code": "gemini_session_error", "detail": str(exc)},
        )
    except Exception:
        logger.exception("Unexpected WebSocket transcription error.")
        await _safe_send_json(
            websocket,
            {
                "type": "error",
                "code": "internal_error",
                "detail": "An unexpected error occurred during live transcription.",
            },
        )
    finally:
        flushed = accumulator.flush()
        if flushed is not None and not client_disconnected:
            await _safe_send_json(
                websocket,
                {
                    "type": "transcript",
                    "transcript_id": str(active_transcript_id),
                    "is_final": True,
                    "delta": flushed.delta,
                    "partial_text": "",
                    "full_text": flushed.full_text,
                },
            )

        elapsed_seconds = max(0, int(round(time.monotonic() - started_at)))
        final_duration = (
            client_duration_seconds
            if client_duration_seconds is not None
            else elapsed_seconds
        )
        final_text = accumulator.full_text

        try:
            await _persist_transcript(
                session_factory,
                db_lock,
                active_transcript_id,
                content=final_text,
                duration_seconds=final_duration,
            )
        except Exception:
            logger.exception(
                "Failed to persist final transcript state (id=%s)",
                active_transcript_id,
            )

        if not client_disconnected:
            await _safe_send_json(
                websocket,
                {
                    "type": "stopped",
                    "transcript_id": str(active_transcript_id),
                    "full_text": final_text,
                    "duration_seconds": final_duration,
                },
            )
            await _safe_close(websocket, code=1000)
