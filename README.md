# VoxFlow AI

Real-time Hindi and English (Hinglish) speech-to-text transcription web application built with **React + TypeScript + Vite**, **Python + FastAPI + WebSockets**, **Neon PostgreSQL (SQLAlchemy + Alembic)**, and **Google Gemini 3.5 Transcribe Live (`gemini-3.5-transcribe-live`)**.

## Architecture

- **Frontend (`frontend/`):** React + TypeScript + Vite SPA that captures microphone audio via Web Audio API (`AudioWorklet`), downsamples to `16 kHz` 16-bit mono PCM, streams audio over WebSockets, displays live incremental and finalized transcripts, and provides full CRUD management over transcription history.
- **Backend (`backend/`):** FastAPI service exposing:
  - `WS /ws/transcribe` — secure WebSocket proxy bridging browser audio chunks to Google Gemini Live API (`gemini-3.5-transcribe-live`) and persisting transcripts to PostgreSQL.
  - `GET/POST/PATCH/DELETE /api/transcripts` — REST CRUD API for transcripts.
  - `GET /health` — service and database health check.
- **Database:** Neon PostgreSQL managed with SQLAlchemy (async) and Alembic migrations.

## Project Structure

```text
voxflow-ai/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── requirements.txt
│   ├── alembic/
│   │   └── versions/
│   └── app/
│       ├── __init__.py
│       ├── main.py
│       ├── config.py
│       ├── database.py
│       ├── models.py
│       ├── schemas.py
│       ├── routers/
│       │   ├── __init__.py
│       │   ├── transcripts.py
│       │   └── ws_transcribe.py
│       └── services/
│           ├── __init__.py
│           └── gemini_live.py
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    ├── public/
    └── src/
        ├── types/
        ├── services/
        └── components/
```

## Setup

### 1. Backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Fill in GEMINI_API_KEY and DATABASE_URL in backend/.env
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend

```powershell
cd frontend
npm install
Copy-Item .env.example .env
# Configure VITE_API_URL and VITE_WS_URL in frontend/.env
npm run dev
```

## Environment Variables

See [backend/.env.example](backend/.env.example) and [frontend/.env.example](frontend/.env.example). Never commit `.env` files.
