import uuid
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.config import Settings, parse_cors_origins
from app.database import get_db
from app.main import create_app
from app.models import Transcript
from tests.test_api import FakeAsyncSession

RENDER_ALLOWED_ORIGINS = (
    '["https://voxflow-ai-livid.vercel.app",'
    '"https://voxflow-fm1qy7x5b-voxflow-ai.vercel.app"]'
)
VERCEL_ORIGIN = "https://voxflow-ai-livid.vercel.app"
VERCEL_PREVIEW_ORIGIN = "https://voxflow-fm1qy7x5b-voxflow-ai.vercel.app"


def test_parse_cors_origins_supports_json_and_csv():
    assert parse_cors_origins(RENDER_ALLOWED_ORIGINS) == [
        VERCEL_ORIGIN,
        VERCEL_PREVIEW_ORIGIN,
    ]
    assert parse_cors_origins(
        "https://voxflow-ai-livid.vercel.app/, https://voxflow-fm1qy7x5b-voxflow-ai.vercel.app "
    ) == [VERCEL_ORIGIN, VERCEL_PREVIEW_ORIGIN]
    assert parse_cors_origins("   ") == ["http://localhost:5173"]


def test_cors_health_and_preflight_for_vercel_origin():
    custom_settings = Settings(allowed_origins=RENDER_ALLOWED_ORIGINS)
    test_app = create_app(custom_settings)
    store: dict[uuid.UUID, Transcript] = {}

    async def override_get_db():
        yield FakeAsyncSession(store)

    test_app.dependency_overrides[get_db] = override_get_db

    try:
        with patch(
            "app.main.check_db_connection",
            new=AsyncMock(return_value=("connected", None)),
        ):
            with TestClient(test_app) as client:
                # GET /health with allowed Vercel origin
                health_resp = client.get(
                    "/health",
                    headers={"Origin": VERCEL_ORIGIN},
                )
                assert health_resp.status_code == 200
                assert health_resp.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
                assert health_resp.headers.get("access-control-allow-credentials") == "true"

                # OPTIONS preflight for /api/transcripts (POST)
                preflight_post = client.options(
                    "/api/transcripts",
                    headers={
                        "Origin": VERCEL_ORIGIN,
                        "Access-Control-Request-Method": "POST",
                        "Access-Control-Request-Headers": "content-type",
                    },
                )
                assert preflight_post.status_code == 200
                assert preflight_post.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
                assert "POST" in preflight_post.headers.get("access-control-allow-methods", "")
                assert "content-type" in preflight_post.headers.get(
                    "access-control-allow-headers", ""
                ).lower()

                # OPTIONS preflight for PATCH / DELETE on preview origin
                preflight_patch = client.options(
                    f"/api/transcripts/{uuid.uuid4()}",
                    headers={
                        "Origin": VERCEL_PREVIEW_ORIGIN,
                        "Access-Control-Request-Method": "PATCH",
                        "Access-Control-Request-Headers": "content-type",
                    },
                )
                assert preflight_patch.status_code == 200
                assert (
                    preflight_patch.headers.get("access-control-allow-origin")
                    == VERCEL_PREVIEW_ORIGIN
                )

                # Actual GET /api/transcripts with allowed Vercel origin
                list_resp = client.get(
                    "/api/transcripts",
                    headers={"Origin": VERCEL_ORIGIN},
                )
                assert list_resp.status_code == 200
                assert list_resp.headers.get("access-control-allow-origin") == VERCEL_ORIGIN

                # Disallowed origin must NOT receive Access-Control-Allow-Origin
                blocked_resp = client.get(
                    "/health",
                    headers={"Origin": "https://unauthorized.example.com"},
                )
                assert blocked_resp.status_code == 200
                assert "access-control-allow-origin" not in blocked_resp.headers
    finally:
        test_app.dependency_overrides.clear()
