import ssl
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.database import build_async_database_config, get_db
from app.main import app
from app.models import Transcript


class _FakeScalarResult:
    def __init__(self, items):
        self._items = items

    def all(self):
        return self._items


class _FakeExecuteResult:
    def __init__(self, scalar_value=None, items=None):
        self._scalar_value = scalar_value
        self._items = items or []

    def scalar_one_or_none(self):
        return self._scalar_value

    def scalar_one(self):
        return self._scalar_value

    def scalars(self):
        return _FakeScalarResult(self._items)


class FakeAsyncSession:
    """Minimal async session double for testing FastAPI CRUD endpoints."""

    def __init__(self, store: dict[uuid.UUID, Transcript]):
        self._store = store

    def add(self, obj: Transcript) -> None:
        now = datetime.now(timezone.utc)
        if obj.id is None:
            obj.id = uuid.uuid4()
        if obj.created_at is None:
            obj.created_at = now
        if obj.updated_at is None:
            obj.updated_at = now
        if obj.content is None:
            obj.content = ""
        if obj.language_mode is None:
            obj.language_mode = "hi-en"
        if obj.source is None:
            obj.source = "manual"
        if obj.duration_seconds is None:
            obj.duration_seconds = 0
        self._store[obj.id] = obj

    async def commit(self) -> None:
        return None

    async def rollback(self) -> None:
        return None

    async def refresh(self, _obj: Transcript) -> None:
        return None

    async def delete(self, obj: Transcript) -> None:
        self._store.pop(obj.id, None)

    async def execute(self, statement):
        compiled = str(statement)
        params = statement.compile().params

        # Single-item lookup by id
        if "WHERE transcripts.id =" in compiled:
            target_id = next(iter(params.values()))
            return _FakeExecuteResult(scalar_value=self._store.get(target_id))

        # Apply optional search filter if present in compiled params
        items = list(self._store.values())
        search_terms = [
            str(v).strip("%").lower()
            for k, v in params.items()
            if "title" in k or "content" in k
        ]
        if search_terms:
            term = search_terms[0]
            items = [
                item
                for item in items
                if term in item.title.lower() or term in item.content.lower()
            ]

        if "count(" in compiled.lower():
            return _FakeExecuteResult(scalar_value=len(items))

        items.sort(key=lambda item: item.created_at, reverse=True)
        offset = int(params.get("param_1", 0)) if "OFFSET" in compiled else 0
        limit = len(items)
        for k, v in params.items():
            if "param_" in k and isinstance(v, int) and "LIMIT" in compiled:
                limit = v
        # Determine offset/limit safely via statement attributes when present
        if getattr(statement, "_offset", None) is not None:
            offset = int(statement._offset)
        if getattr(statement, "_limit", None) is not None:
            limit = int(statement._limit)

        return _FakeExecuteResult(items=items[offset : offset + limit])


@pytest.fixture
def client_with_fake_db():
    store: dict[uuid.UUID, Transcript] = {}

    async def override_get_db():
        yield FakeAsyncSession(store)

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def test_build_async_database_config_neon_ssl():
    raw = "postgresql://user:pass@ep-cool-123.us-east-2.aws.neon.tech/voxflow?sslmode=require&channel_binding=require"
    url, connect_args = build_async_database_config(raw)

    assert url == "postgresql+asyncpg://user:pass@ep-cool-123.us-east-2.aws.neon.tech/voxflow"
    assert isinstance(connect_args.get("ssl"), ssl.SSLContext)


def test_build_async_database_config_postgres_scheme():
    raw = "postgres://user:pass@db.example.com:5432/voxflow?ssl=true"
    url, connect_args = build_async_database_config(raw)

    assert url == "postgresql+asyncpg://user:pass@db.example.com:5432/voxflow"
    assert isinstance(connect_args.get("ssl"), ssl.SSLContext)


def test_build_async_database_config_rejects_sqlite_and_empty():
    with pytest.raises(ValueError, match="SQLite"):
        build_async_database_config("sqlite+aiosqlite:///./test.db")

    with pytest.raises(ValueError, match="empty"):
        build_async_database_config("   ")


def test_health_endpoint_connected():
    with patch("app.main.check_db_connection", new=AsyncMock(return_value=("connected", None))):
        with TestClient(app) as client:
            response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"


def test_health_endpoint_degraded_when_unconfigured():
    with patch(
        "app.main.check_db_connection",
        new=AsyncMock(return_value=("not_configured", "DATABASE_URL is not configured.")),
    ):
        with TestClient(app) as client:
            response = client.get("/health")

    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == "not_configured"


def test_check_db_connection_sanitizes_errors():
    import asyncio
    from unittest.mock import MagicMock
    from app.database import check_db_connection

    mock_engine = MagicMock()
    mock_engine.connect.side_effect = RuntimeError(
        "postgresql+asyncpg://secretuser:secretpass@ep-hidden.neon.tech/db"
    )
    with patch("app.database.get_engine", return_value=mock_engine):
        status_label, detail = asyncio.run(check_db_connection())

    assert status_label == "error"
    assert detail == "Database connection failed (RuntimeError)."
    assert "secretpass" not in detail
    assert "secretuser" not in detail


def test_transcript_crud_flow(client_with_fake_db: TestClient):
    # Create
    create_resp = client_with_fake_db.post(
        "/api/transcripts",
        json={
            "title": "  Product Sync Hinglish  ",
            "content": "Aaj hum VoxFlow AI launch kar rahe hain.",
            "language_mode": "hi-en",
            "source": "manual",
            "duration_seconds": 42,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    transcript_id = created["id"]
    assert created["title"] == "Product Sync Hinglish"
    assert created["content"] == "Aaj hum VoxFlow AI launch kar rahe hain."
    assert created["language_mode"] == "hi-en"
    assert created["duration_seconds"] == 42

    # List & Search
    list_resp = client_with_fake_db.get("/api/transcripts?q=VoxFlow")
    assert list_resp.status_code == 200
    listed = list_resp.json()
    assert listed["total"] == 1
    assert len(listed["items"]) == 1
    assert listed["items"][0]["id"] == transcript_id

    # Read single
    get_resp = client_with_fake_db.get(f"/api/transcripts/{transcript_id}")
    assert get_resp.status_code == 200
    assert get_resp.json()["title"] == "Product Sync Hinglish"

    # Update (PATCH)
    patch_resp = client_with_fake_db.patch(
        f"/api/transcripts/{transcript_id}",
        json={"title": "Updated Sync", "duration_seconds": 60},
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["title"] == "Updated Sync"
    assert patched["duration_seconds"] == 60
    assert patched["content"] == "Aaj hum VoxFlow AI launch kar rahe hain."

    # Delete
    delete_resp = client_with_fake_db.delete(f"/api/transcripts/{transcript_id}")
    assert delete_resp.status_code == 204

    # Verify deleted -> 404
    after_delete = client_with_fake_db.get(f"/api/transcripts/{transcript_id}")
    assert after_delete.status_code == 404


def test_transcript_validation_and_404_errors(client_with_fake_db: TestClient):
    # Blank title rejected
    blank_title = client_with_fake_db.post(
        "/api/transcripts",
        json={"title": "   ", "content": "hello"},
    )
    assert blank_title.status_code == 422

    # Invalid language mode rejected
    bad_lang = client_with_fake_db.post(
        "/api/transcripts",
        json={"title": "Test", "language_mode": "fr"},
    )
    assert bad_lang.status_code == 422

    # Empty PATCH rejected
    fake_id = str(uuid.uuid4())
    empty_patch = client_with_fake_db.patch(f"/api/transcripts/{fake_id}", json={})
    assert empty_patch.status_code == 422

    # Non-existent transcript returns 404
    missing = client_with_fake_db.get(f"/api/transcripts/{fake_id}")
    assert missing.status_code == 404

    # Malformed UUID returns 422
    bad_uuid = client_with_fake_db.get("/api/transcripts/not-a-uuid")
    assert bad_uuid.status_code == 422
