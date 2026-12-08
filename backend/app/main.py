import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.config import get_settings
from app.database import check_db_connection, dispose_engine
from app.routers.transcripts import router as transcripts_router
from app.routers.ws_transcribe import router as ws_transcribe_router
from app.schemas import HealthResponse

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Manage application startup and shutdown lifecycle."""
    yield
    await dispose_engine()


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(_request: Request, _exc: SQLAlchemyError) -> JSONResponse:
    """Return a safe error response for database errors without leaking credentials."""
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "A database error occurred while processing your request."},
    )


app.include_router(transcripts_router)
app.include_router(ws_transcribe_router)


@app.get("/health", response_model=HealthResponse, tags=["health"])
async def health_check() -> JSONResponse:
    """Verify API availability and PostgreSQL connectivity."""
    db_status, detail = await check_db_connection()
    is_healthy = db_status == "connected"
    payload = HealthResponse(
        status="ok" if is_healthy else "degraded",
        service=settings.app_name,
        environment=settings.app_env,
        database=db_status,  # type: ignore[arg-type]
        detail=detail,
    )
    http_status = status.HTTP_200_OK if is_healthy else status.HTTP_503_SERVICE_UNAVAILABLE
    return JSONResponse(status_code=http_status, content=payload.model_dump())
