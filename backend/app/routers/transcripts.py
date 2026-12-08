from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Transcript
from app.schemas import (
    TranscriptCreate,
    TranscriptListResponse,
    TranscriptResponse,
    TranscriptUpdate,
)

router = APIRouter(prefix="/api/transcripts", tags=["transcripts"])


async def _get_transcript_or_404(db: AsyncSession, transcript_id: UUID) -> Transcript:
    result = await db.execute(select(Transcript).where(Transcript.id == transcript_id))
    transcript = result.scalar_one_or_none()
    if transcript is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Transcript {transcript_id} not found.",
        )
    return transcript


@router.post("", response_model=TranscriptResponse, status_code=status.HTTP_201_CREATED)
async def create_transcript(
    payload: TranscriptCreate,
    db: AsyncSession = Depends(get_db),
) -> Transcript:
    """Create a new transcript record."""
    transcript = Transcript(
        title=payload.title,
        content=payload.content,
        language_mode=payload.language_mode,
        source=payload.source,
        duration_seconds=payload.duration_seconds,
    )
    db.add(transcript)
    await db.commit()
    await db.refresh(transcript)
    return transcript


@router.get("", response_model=TranscriptListResponse)
async def list_transcripts(
    q: str | None = Query(default=None, max_length=200, description="Search title or content"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> TranscriptListResponse:
    """List transcripts ordered newest-first with optional search and pagination."""
    base_query = select(Transcript)
    count_query = select(func.count()).select_from(Transcript)

    if q and q.strip():
        pattern = f"%{q.strip()}%"
        search_filter = or_(
            Transcript.title.ilike(pattern),
            Transcript.content.ilike(pattern),
        )
        base_query = base_query.where(search_filter)
        count_query = count_query.where(search_filter)

    total_result = await db.execute(count_query)
    total = int(total_result.scalar_one())

    items_result = await db.execute(
        base_query.order_by(Transcript.created_at.desc()).offset(offset).limit(limit)
    )
    items = list(items_result.scalars().all())

    return TranscriptListResponse(
        items=[TranscriptResponse.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{transcript_id}", response_model=TranscriptResponse)
async def get_transcript(
    transcript_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> Transcript:
    """Retrieve a single transcript by ID."""
    return await _get_transcript_or_404(db, transcript_id)


@router.patch("/{transcript_id}", response_model=TranscriptResponse)
async def update_transcript(
    transcript_id: UUID,
    payload: TranscriptUpdate,
    db: AsyncSession = Depends(get_db),
) -> Transcript:
    """Update a transcript's title, content, language mode, or duration."""
    transcript = await _get_transcript_or_404(db, transcript_id)
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(transcript, field, value)
    transcript.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(transcript)
    return transcript


@router.delete("/{transcript_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_transcript(
    transcript_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Delete a transcript by ID."""
    transcript = await _get_transcript_or_404(db, transcript_id)
    await db.delete(transcript)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
