<div align="center">

# VoxFlow AI

### Real-Time Multilingual Speech Intelligence

A full-stack, AI-powered real-time speech-to-text web application supporting **Hindi**, **English**, and **code-switched Hinglish** — streaming browser microphone audio over WebSockets to **Google Gemini Live (`gemini-3.5-transcribe-live`)** and persisting transcripts in **Neon PostgreSQL**.

[![Live Demo](https://img.shields.io/badge/Live%20App-Vercel-0F172A?style=for-the-badge&logo=vercel&logoColor=white)](https://voxflow-ai-livid.vercel.app)
[![GitHub Repo](https://img.shields.io/badge/Source-GitHub-2563EB?style=for-the-badge&logo=github&logoColor=white)](https://github.com/tanmayiraj/voxflow-ai)
![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688?style=flat-square&logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Neon-PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Gemini Live](https://img.shields.io/badge/Google-Gemini%203.5%20Transcribe%20Live-7C3AED?style=flat-square&logo=google&logoColor=white)

**[Open Live Application](https://voxflow-ai-livid.vercel.app)** · **[Explore Repository](https://github.com/tanmayiraj/voxflow-ai)** · **[API Documentation](#backend-architecture--api-documentation)** · **[Local Setup](#local-setup)**

---

<img src="docs/screenshots/dashboard-hero.png" alt="VoxFlow AI Dashboard" width="100%" />

</div>

---

## Why VoxFlow AI?

In bilingual workplaces, technical interviews, and everyday voice notes across India and global teams, speakers rarely stay within a single language boundary. A typical sentence shifts fluidly between **Hindi**, **English**, and **code-switched Hinglish** (*"Aaj hum backend deployment check kar rahe hain, and WebSocket latency looks solid"*).

Most speech-to-text tools struggle with this reality in two ways:
1. **Batch-only pipelines** require recording a file, uploading it, and waiting seconds before any text appears.
2. **Monolingual ASR configs** force users to pick either Hindi or English, misrecognizing mixed vocabulary and technical terms.

**VoxFlow AI** solves both problems with an end-to-end streaming architecture:
- Captures raw microphone audio directly in the browser, resamples it inside an off-main-thread `AudioWorklet` to `16 kHz` mono 16-bit PCM, and streams `100 ms` binary frames over a persistent WebSocket.
- Bridges audio securely through a FastAPI backend proxy to **Google's `gemini-3.5-transcribe-live`** model, reading `server_content.input_transcription` for low-latency partial updates and finalized speech turns.
- Automatically persists live sessions, durations, and manual notes to **Neon PostgreSQL**, backed by full search and CRUD workflows.

---

## Implemented Features

- **Real-Time Microphone Capture:** Browser `getUserMedia` integration with permission/device error handling, `AudioContext` management, and an `AudioWorklet` (`pcm-processor.js`) downsampling audio to `16 kHz` 16-bit little-endian mono PCM.
- **Hindi, English & Hinglish Transcription:** Configurable session modes (`hi-en` Hindi + English, `hi` Hindi, `en` English, and `auto` Auto-Detect) powered by `gemini-3.5-transcribe-live`.
- **Live Streaming UI:** Animated 28-bar `AnalyserNode` audio waveform, live recording timer (`MM:SS`), connection status badges, inline partial transcript highlighting, and finalized transcript commits.
- **Bidirectional WebSocket Proxy:** Full-duplex `/ws/transcribe` endpoint forwarding binary audio frames, handling `ping`/`pong`, `update_title`, and `stop` control commands, supporting multi-turn speech sessions, and flushing remaining partial text on abrupt disconnects.
- **Neon PostgreSQL Persistence:** Automatic transcript creation on session start, incremental database updates during active recording, and final `duration_seconds` persistence.
- **Full CRUD & Search:** Create manual transcripts, browse history sorted newest-first, search case-insensitively (`?q=`) across titles and content, edit metadata/text, copy to clipboard, and delete with two-step confirmation.
- **Executive Dashboard & Responsive Layout:** KPI cards (total transcriptions, total recording duration, language capability), recent activity feed, API/DB health indicator, and mobile-friendly navigation.

---

## System Architecture

```mermaid
flowchart LR
    Mic["Browser Microphone"] -->|"Float32 Audio"| Worklet["AudioWorklet (pcm-processor.js)\nResample to 16kHz Int16 PCM"]
    Worklet -->|"Binary PCM Frames + JSON Control"| WS["FastAPI WebSocket\n(/ws/transcribe)"]
    ReactUI["React + TypeScript SPA\n(Dashboard, Live Studio, History)"] <-->|"HTTPS REST (/api/transcripts, /health)"| RestAPI["FastAPI REST Routers\n(Pydantic v2 Validation)"]
    ReactUI <-->|"Live Partial & Final Events"| WS
    WS <-->|"Bidirectional Streaming\n(google-genai AsyncSession)"| Gemini["Google Gemini Live API\n(gemini-3.5-transcribe-live)"]
    WS -->|"Incremental & Final Persistence"| DB[("Neon PostgreSQL\n(SQLAlchemy + asyncpg)")]
    RestAPI <-->|"Async CRUD Queries"| DB
```

### Audio & Transcript Data Flow

1. **Capture & Resampling (Frontend):** `LiveAudioStreamer` requests microphone access (`channelCount: 1`, echo cancellation, noise suppression), routes the stream through an `AnalyserNode` for waveform rendering and `pcm-processor.js` (`AudioWorkletProcessor`) to output `1600`-sample (`100 ms`) `16 kHz` `Int16` PCM buffers.
2. **WebSocket Transport:** The browser opens `WS /ws/transcribe?language_mode=hi-en&title=...`, receives a `ready` payload with the created PostgreSQL `transcript_id`, and streams raw binary PCM frames.
3. **Gemini Live Streaming (Backend):** `GeminiLiveService` opens an async `client.aio.live.connect(model="gemini-3.5-transcribe-live")` session configured with `response_modalities=["TEXT"]` and `input_audio_transcription=AudioTranscriptionConfig()`. Concurrent `asyncio` tasks forward PCM blobs (`audio/pcm;rate=16000`) uplink and consume `session.receive()` downlink across speech turns.
4. **Input Transcription Extraction:** The backend reads `server_content.input_transcription` (`text` and `finished`) and `turn_complete`/`generation_complete` via `TranscriptAccumulator`—never reading `model_turn` as transcript text.
5. **Live UI & Persistence:** Incremental and finalized segments stream back to the React studio immediately while the backend saves content periodically during recording and commits final text and `duration_seconds` on `stop` or disconnect.

### Layer Responsibilities

| Layer | Responsibility |
| :--- | :--- |
| **Frontend (`frontend/`)** | Microphone permissions, `16 kHz` PCM encoding, waveform visualization, live transcript rendering, REST CRUD & search UI |
| **Backend (`backend/`)** | Request validation, CORS enforcement, WebSocket session orchestration, Gemini API key isolation, async DB persistence |
| **AI Service (`gemini_live.py`)** | `google-genai` Live session lifecycle, `input_audio_transcription` extraction, multi-turn segment buffering |
| **Database (Neon PostgreSQL)** | Durable storage of `transcripts` records, UUID primary keys, UTC timestamps, full-text `ILIKE` search |

---

## Technology Stack

| Technology | Layer | Why It Is Used |
| :--- | :--- | :--- |
| **React 18 + TypeScript** | Frontend UI | Component modularity with strict compile-time safety across REST and WebSocket payloads |
| **Vite 6** | Frontend Build | Fast HMR development server and optimized static bundle for Vercel deployment |
| **Tailwind CSS 3.4** | Styling | Utility-first responsive layout and consistent light-mode SaaS visual hierarchy |
| **Lucide React** | Icons | Lightweight, tree-shakable vector iconography |
| **Web Audio API (`AudioWorklet`)** | Browser Audio | Off-main-thread resampling to `16 kHz` mono PCM without UI jank |
| **Python 3.12 + FastAPI** | Backend API | Async-native HTTP + WebSocket server with automatic OpenAPI/Pydantic validation |
| **`google-genai` SDK** | AI Integration | Official async client for bidirectional `gemini-3.5-transcribe-live` sessions |
| **SQLAlchemy 2 (Async) + `asyncpg`** | ORM & Driver | High-throughput non-blocking PostgreSQL access with connection pooling and `pool_pre_ping` |
| **Alembic** | Migrations | Versioned, reproducible schema evolution against Neon PostgreSQL |
| **Neon PostgreSQL** | Database | Serverless managed PostgreSQL with SSL support and pooled connections |

---

## Live Demo & Application Walkthrough

- **Production Web App:** [https://voxflow-ai-livid.vercel.app](https://voxflow-ai-livid.vercel.app)

### Live Transcription Studio

Real-time microphone capture with a live recording timer, animated 28-bar audio waveform, language mode selector (`hi-en`, `hi`, `en`, `auto`), and streaming partial/finalized transcript output.

![Live Transcription Studio](docs/screenshots/live-studio.png)

### Transcription History & Search

Searchable session history stored in Neon PostgreSQL with language badges, source indicators (`Live` / `Manual`), duration metadata, and two-step delete confirmation.

![Transcription History and Search](docs/screenshots/history.png)

### Transcript Details, Editing & CRUD

Interactive modal for inspecting full transcripts, updating titles, language modes, or content (`PATCH /api/transcripts/{id}`), copying text, and deleting records.

![Transcript Editor and CRUD Modal](docs/screenshots/transcript-editor.png)

---

## Backend Architecture & API Documentation

### REST Endpoints

| Method | Endpoint | Purpose | Success Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Check API availability and Neon PostgreSQL connectivity (`SELECT 1`) | `200 OK` (`503` if degraded) |
| `POST` | `/api/transcripts` | Create a manual or pre-captured transcript record | `201 Created` |
| `GET` | `/api/transcripts` | List transcripts newest-first with `?q=`, `limit` (`1–200`), `offset` | `200 OK` |
| `GET` | `/api/transcripts/{transcript_id}` | Fetch a single transcript by UUID | `200 OK` (`404` if missing) |
| `PATCH` | `/api/transcripts/{transcript_id}` | Partially update `title`, `content`, `language_mode`, or `duration_seconds` | `200 OK` (`404` / `422`) |
| `DELETE` | `/api/transcripts/{transcript_id}` | Delete a transcript record by UUID | `204 No Content` (`404` if missing) |

<details>
<summary>REST Request &amp; Response Examples</summary>

**`GET /health`**

```json
{
  "status": "ok",
  "service": "VoxFlow AI API",
  "environment": "production",
  "database": "connected",
  "detail": null
}
```

**`POST /api/transcripts`**

```json
{
  "title": "Product Sync – Hinglish",
  "content": "Aaj hum VoxFlow AI deployment test kar rahe hain.",
  "language_mode": "hi-en",
  "source": "manual",
  "duration_seconds": 45
}
```

*Valid `language_mode` values:* `"hi-en"`, `"hi"`, `"en"`, `"auto"`.  
*Valid `source` values:* `"live"`, `"manual"`.

**`GET /api/transcripts?q=VoxFlow&limit=50&offset=0`**

```json
{
  "items": [
    {
      "id": "94e20eab-3cc2-4876-85b3-47cf3987bc84",
      "title": "Product Sync – Hinglish",
      "content": "Aaj hum VoxFlow AI deployment test kar rahe hain.",
      "language_mode": "hi-en",
      "source": "manual",
      "duration_seconds": 45,
      "created_at": "2026-12-09T01:33:00.529000Z",
      "updated_at": "2026-12-09T01:33:00.529000Z"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

**`PATCH /api/transcripts/{transcript_id}`**

```json
{
  "title": "Updated Sync Notes",
  "duration_seconds": 60
}
```

</details>

### WebSocket Protocol (`/ws/transcribe`)

**Connection URL:**
```text
WS /ws/transcribe?language_mode=hi-en&title=Optional+Title&transcript_id=<optional-uuid>
```

- **Client → Server Frames:**
  - **Binary frame:** Raw `16 kHz`, 16-bit signed little-endian mono PCM (`3200` bytes per `100 ms` chunk).
  - **JSON control frames:**
    - `{"type": "ping"}` — heartbeat keepalive.
    - `{"type": "update_title", "title": "New Title"}` — updates the active record title in PostgreSQL.
    - `{"type": "stop", "duration_seconds": 18}` — signals `audio_stream_end=True` to Gemini, flushes trailing transcriptions, saves final duration, and closes cleanly.

- **Server → Client JSON Events:**

<details>
<summary>WebSocket Server Event Payloads</summary>

```json
{ "type": "ready", "transcript_id": "uuid", "model": "gemini-3.5-transcribe-live", "language_mode": "hi-en" }
```

```json
{
  "type": "transcript",
  "transcript_id": "uuid",
  "is_final": false,
  "delta": "Aaj hum ",
  "partial_text": "Aaj hum",
  "full_text": "Aaj hum"
}
```

```json
{
  "type": "stopped",
  "transcript_id": "uuid",
  "full_text": "Aaj hum VoxFlow test kar rahe hain.",
  "duration_seconds": 18
}
```

```json
{ "type": "error", "code": "gemini_session_error", "detail": "Gemini Live transcription session failed." }
```

</details>

---

## Database Design

Schema managed via SQLAlchemy (`backend/app/models.py`) and Alembic (`backend/alembic/versions/0001_create_transcripts_table.py`).

### Table: `transcripts`

| Column | PostgreSQL Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY`, `NOT NULL` | Server-generated UUID identifier |
| `title` | `VARCHAR(255)` | `NOT NULL` | Session or note title |
| `content` | `TEXT` | `NOT NULL`, default `''` | Full transcribed or manually entered text |
| `language_mode` | `VARCHAR(32)` | `NOT NULL`, default `'hi-en'` | Selected language mode (`hi-en`, `hi`, `en`, `auto`) |
| `source` | `VARCHAR(16)` | `NOT NULL`, default `'manual'` | Origin (`live` or `manual`) |
| `duration_seconds` | `INTEGER` | `NOT NULL`, default `0` | Recording length in seconds |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()`, indexed | Creation timestamp (UTC) |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` | Last modification timestamp (UTC) |

**Indexes:**
- `transcripts_pkey` (`UNIQUE BTREE` on `id`)
- `ix_transcripts_created_at` (`BTREE` on `created_at`) for fast newest-first history queries.

---

## Project Structure

```text
voxflow-ai/
├── .gitignore
├── README.md
├── docs/
│   └── screenshots/
│       ├── dashboard-hero.png
│       ├── history.png
│       ├── live-studio.png
│       └── transcript-editor.png
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── pytest.ini
│   ├── requirements.txt
│   ├── alembic/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/
│   │       └── 0001_create_transcripts_table.py
│   ├── app/
│   │   ├── __init__.py
│   │   ├── config.py                  # Pydantic settings + JSON/CSV CORS parsing
│   │   ├── database.py                # Async SQLAlchemy engine, Neon SSL config, /health check
│   │   ├── main.py                    # FastAPI factory, CORSMiddleware, exception handler
│   │   ├── models.py                  # Transcript ORM model
│   │   ├── schemas.py                 # Pydantic v2 request/response schemas
│   │   ├── routers/
│   │   │   ├── __init__.py
│   │   │   ├── transcripts.py         # REST CRUD endpoints (/api/transcripts)
│   │   │   └── ws_transcribe.py       # WebSocket live transcription endpoint (/ws/transcribe)
│   │   └── services/
│   │       ├── __init__.py
│   │       └── gemini_live.py         # Gemini Live API session & TranscriptAccumulator
│   └── tests/
│       ├── __init__.py
│       ├── test_api.py                # DB URL normalization, /health sanitization & CRUD tests
│       ├── test_cors.py               # ALLOWED_ORIGINS parsing & CORS preflight tests
│       └── test_gemini_and_ws.py      # Gemini Live config, accumulator & WebSocket tests
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── postcss.config.js
    ├── tailwind.config.js
    ├── tsconfig.app.json
    ├── tsconfig.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    ├── public/
    │   └── pcm-processor.js           # AudioWorklet downsampling mic audio to 16kHz Int16 PCM
    └── src/
        ├── App.tsx                    # Responsive shell, navigation & CRUD state
        ├── index.css                  # Tailwind directives & base typography
        ├── main.tsx                   # React root mount
        ├── vite-env.d.ts              # Typed Vite import.meta.env variables
        ├── components/
        │   ├── DashboardView.tsx      # KPI summary, quick actions & recent activity
        │   ├── HistoryView.tsx        # Searchable history list & two-step delete
        │   ├── LiveRecorderView.tsx   # Studio controls, live/final transcript & save
        │   ├── TranscriptModal.tsx    # Create, view, edit & delete modal
        │   └── WaveformVisualizer.tsx # 28-bar real-time frequency visualizer
        ├── services/
        │   ├── api.ts                 # Typed REST client (VITE_API_URL)
        │   └── audioStreamer.ts       # Mic capture, AnalyserNode & WebSocket client (VITE_WS_URL)
        ├── types/
        │   └── transcript.ts          # Shared TypeScript domain interfaces
        └── utils/
            └── format.ts              # Timer, duration & timestamp formatters
```

---

## Local Setup

### Prerequisites

- **Python** `3.12+`
- **Node.js** `20+` and `npm`
- **Git**
- A **Neon PostgreSQL** database connection string
- A **Google Gemini API key** with access to `gemini-3.5-transcribe-live`

### 1. Clone the Repository

```bash
git clone https://github.com/tanmayiraj/voxflow-ai.git
cd voxflow-ai
```

### 2. Backend Setup

Create a virtual environment at the project root and install Python dependencies:

```powershell
# Windows PowerShell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
```

```bash
# macOS / Linux
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env
```

Update `backend/.env` with your `GEMINI_API_KEY` and Neon `DATABASE_URL`, then apply database migrations and start FastAPI:

```bash
cd backend
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend Setup

Open a new terminal in `frontend/`:

```powershell
# Windows PowerShell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

```bash
# macOS / Linux
cd frontend
npm install
cp .env.example .env
npm run dev
```

The application runs locally at `http://localhost:5173` and communicates with the FastAPI server at `http://localhost:8000`.

---

## Environment Variables

All credentials and environment-specific settings are injected via `.env` files (excluded from Git via `.gitignore`). **Never expose `GEMINI_API_KEY` or `DATABASE_URL` in frontend code or `VITE_*` variables.**

### Backend (`backend/.env`)

| Variable | Example / Placeholder | Purpose |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | `your_gemini_api_key_here` | Server-side Google Gemini API key (never sent to browsers) |
| `GEMINI_LIVE_MODEL` | `gemini-3.5-transcribe-live` | Gemini Live transcription model identifier |
| `DATABASE_URL` | `postgresql+asyncpg://user:password@host/dbname?ssl=require` | Neon PostgreSQL connection string (`postgresql://` and `sslmode=require` are normalized automatically) |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Allowed CORS origins (supports comma-separated or JSON array strings) |
| `APP_ENV` | `development` | Runtime environment label surfaced by `/health` |

### Frontend (`frontend/.env`)

| Variable | Example / Placeholder | Purpose |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://localhost:8000` | Base HTTP/HTTPS URL for REST endpoints (`/health`, `/api/transcripts`) |
| `VITE_WS_URL` | `ws://localhost:8000` | Base WS/WSS URL for real-time audio streaming (`/ws/transcribe`) |

---

## Testing & Quality Assurance

### Automated Backend Test Suite (`pytest`)

Run from `backend/` using the root virtual environment:

```bash
cd backend
../.venv/Scripts/pytest.exe -v   # Windows
# or: ../.venv/bin/pytest -v      # macOS / Linux
```

**Verified coverage (`20 passed`):**
- `tests/test_api.py` — Neon SSL/URL normalization (`sslmode=require`, `channel_binding` stripping, SQLite/empty URL rejection), `/health` connected/degraded states, credential error sanitization, and full REST CRUD + validation (`201`, `200`, `204`, `404`, `422`) using an in-memory `AsyncSession` double.
- `tests/test_cors.py` — `ALLOWED_ORIGINS` parsing (JSON array + CSV) and CORS `OPTIONS` preflight + origin enforcement for Vercel origins.
- `tests/test_gemini_and_ws.py` — `LiveConnectConfig` compatibility with `google-genai`, `server_content.input_transcription` extraction (verifying `model_turn` is ignored), multi-turn `TranscriptAccumulator`, `GeminiLiveService` lifecycle, and `/ws/transcribe` streaming, disconnect flushing, and error handling using mocked Gemini sessions.

### Frontend Type Checking & Production Build

```bash
cd frontend
npm run typecheck
npm run build
```

Both `tsc -b --noEmit` and `vite build` compile cleanly with strict TypeScript enabled.

### Live Infrastructure Checks

- **Neon PostgreSQL:** Alembic migration `0001_create_transcripts` applied cleanly (`alembic upgrade head`) against Neon (`PostgreSQL 18.7`), followed by verified live `POST`/`GET`/`PATCH`/`DELETE` and `/health` checks.
- **Gemini Live API:** Verified live model resolution and bidirectional WebSocket handshake against `gemini-3.5-transcribe-live`.

---

## Deployment Architecture

VoxFlow AI is deployed across three specialized cloud services:

| Component | Platform | Production Endpoint / Role |
| :--- | :--- | :--- |
| **Frontend SPA** | **Vercel** | [https://voxflow-ai-livid.vercel.app](https://voxflow-ai-livid.vercel.app) — static Vite build (`npm run build` → `dist/`) |
| **Backend & WebSocket Proxy** | **Render** | FastAPI + Uvicorn service (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`) |
| **Database** | **Neon** | Managed serverless PostgreSQL (`transcripts` table + Alembic migrations) |

### Required Production Environment Variables

- **Vercel (Frontend — baked at build time):**
  - `VITE_API_URL=https://<your-render-backend-domain>`
  - `VITE_WS_URL=wss://<your-render-backend-domain>`
- **Render (Backend — root directory `backend`):**
  - `GEMINI_API_KEY` *(secret)*
  - `GEMINI_LIVE_MODEL=gemini-3.5-transcribe-live`
  - `DATABASE_URL` *(secret Neon pooled connection string)*
  - `ALLOWED_ORIGINS=https://voxflow-ai-livid.vercel.app`
  - `APP_ENV=production`

> **Important:** HTTPS (`https://`) and Secure WebSockets (`wss://`) are required in production because modern browsers block `navigator.mediaDevices.getUserMedia` on insecure HTTP origins outside `localhost`.

---

## Security & Engineering Considerations

- **Server-Side API Key Isolation:** `GEMINI_API_KEY` is read exclusively by `backend/app/config.py` and `GeminiLiveService`. The frontend never receives or stores AI credentials and communicates only with the FastAPI proxy.
- **Sanitized Error Reporting:** `check_db_connection()` in `database.py` logs only the exception class name and returns a sanitized `detail` string in `/health`, while the global `SQLAlchemyError` handler prevents internal database URIs or stack traces from leaking in HTTP responses.
- **Hardened CORS Configuration:** `parse_cors_origins()` normalizes both comma-separated strings and JSON arrays (such as Render environment values), strips trailing slashes, and pairs explicit `allow_origins` with `allow_credentials=True` rather than wildcard `*`.
- **PostgreSQL Driver & Connection Resilience:** `build_async_database_config()` rejects SQLite URLs, converts standard `postgresql://`/`postgres://` URIs to `postgresql+asyncpg://`, translates `sslmode=require` into an `ssl.SSLContext`, and configures SQLAlchemy with `pool_pre_ping=True` and `pool_recycle=300` for serverless Neon sleep/wake cycles.
- **WebSocket Concurrency & Data Safety:** Database updates during live streaming are serialized via an `asyncio.Lock` over short-lived `AsyncSession` contexts to prevent concurrent `asyncpg` protocol errors, while a `finally` block flushes unfinalized partial speech and records final duration even on abrupt client disconnects.
- **Strict `.gitignore` Hygiene:** All `.env` files, virtual environments, caches, and build artifacts are excluded from version control.

---

## Future Improvements

> The items below are **planned extensions**, not currently implemented features.

- **Speaker Diarization:** Identify and label multiple speakers in meetings and interview recordings.
- **Transcript Export Formats:** One-click export to Markdown, plain text (`.txt`), JSON, and timestamped subtitle formats (`.srt` / `.vtt`).
- **Expanded Language Support:** Dedicated presets and script formatting controls for additional regional Indian and international languages.
- **Audio Retention & Playback Sync:** Optional object-storage audio archiving linked to transcript timestamps for click-to-seek review.
- **Authentication & Multi-User Workspaces:** User accounts, role-based sharing, and per-user transcript isolation.
- **Transcript Analytics:** Word counts, speaking-rate metrics, and language-mix summaries per session.

---

## Feedback & Contributions

Technical feedback, bug reports, and pull requests are welcome.

1. Fork the repository at [https://github.com/tanmayiraj/voxflow-ai](https://github.com/tanmayiraj/voxflow-ai).
2. Create a feature branch (`git checkout -b feat/your-improvement`).
3. Ensure backend tests (`pytest -v`) and frontend checks (`npm run typecheck && npm run build`) pass before opening a Pull Request.

If you encounter any issues or have architectural suggestions, please open an issue on GitHub.
