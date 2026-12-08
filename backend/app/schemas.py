from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

LanguageMode = Literal["hi-en", "hi", "en", "auto"]
TranscriptSource = Literal["live", "manual"]


class TranscriptCreate(BaseModel):
    """Payload for creating a transcript record."""

    title: str = Field(default="Untitled Transcript", min_length=1, max_length=255)
    content: str = Field(default="", max_length=100_000)
    language_mode: LanguageMode = Field(default="hi-en")
    source: TranscriptSource = Field(default="manual")
    duration_seconds: int = Field(default=0, ge=0, le=86_400)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Title cannot be blank.")
        return stripped

    @field_validator("content")
    @classmethod
    def normalize_content(cls, value: str) -> str:
        return value.strip()


class TranscriptUpdate(BaseModel):
    """Payload for partially updating a transcript record."""

    title: str | None = Field(default=None, min_length=1, max_length=255)
    content: str | None = Field(default=None, max_length=100_000)
    language_mode: LanguageMode | None = Field(default=None)
    duration_seconds: int | None = Field(default=None, ge=0, le=86_400)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Title cannot be blank.")
        return stripped

    @field_validator("content")
    @classmethod
    def normalize_content(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip()

    @model_validator(mode="after")
    def ensure_any_field_present(self) -> "TranscriptUpdate":
        if (
            self.title is None
            and self.content is None
            and self.language_mode is None
            and self.duration_seconds is None
        ):
            raise ValueError("At least one field must be provided for update.")
        return self


class TranscriptResponse(BaseModel):
    """Serialized transcript returned by REST endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    content: str
    language_mode: str
    source: str
    duration_seconds: int
    created_at: datetime
    updated_at: datetime


class TranscriptListResponse(BaseModel):
    """Paginated list of transcripts."""

    items: list[TranscriptResponse]
    total: int
    limit: int
    offset: int


class HealthResponse(BaseModel):
    """Response schema for the /health endpoint."""

    status: Literal["ok", "degraded"]
    service: str
    environment: str
    database: Literal["connected", "not_configured", "error"]
    detail: str | None = None
