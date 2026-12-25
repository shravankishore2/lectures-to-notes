# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Lectures-to-Notes** — lecture audio/video (uploaded file or pasted link) → Cornell notes + summary + MCQ quiz. Full stack: Python/FastAPI backend with a Whisper + Gemini pipeline, React/Vite frontend. `README.md` has the architecture diagram, API table, and deploy steps; read it first.

The parent folder holds planning material: `../lecture_to_notes_detailed_roadmap.html` (original 5-phase plan) and a ~5 min third-party lecture (kept outside the repo) used as a local end-to-end test asset. **It is copyrighted: never commit its transcript/notes or use it in the demo** (`outputs/` is gitignored for this reason).

**Read-only demo** (`demo/`, `frontend/src/demo/`, see `demo/README.md`): three MIT OCW lectures (CC BY-NC-SA 4.0) processed once, built by `npm run build:demo` into one inlined `index.html`, served by Caddy on the Oracle VM only at `notes.68-233-96-25.sslip.io/guest?k=<key>` (`guest.py rotate|show|off` on the VM). The demo data is CC BY-NC-SA, not MIT; keep the per-lecture credit on every page.

## Commands

The Python venv lives at the repo root (`.venv/`, Homebrew Python 3.13), shared by backend and CLI; use `python -m pip`.

```bash
# backend (run from backend/)
../.venv/bin/python -m pip install -r requirements-dev.txt
../.venv/bin/python -m uvicorn app.main:app --reload --port 8000
../.venv/bin/python -m pytest                 # 76 tests, ~12 s (file-disguise tests use ffmpeg, skipped without it); no Whisper/yt-dlp network/API key needed
../.venv/bin/python -m pytest tests/test_api.py::test_full_flow_and_cleanup   # single test

# pipeline without the server (from backend/)
../.venv/bin/python cli.py path/to/lecture.mp4 -o ../outputs
../.venv/bin/python cli.py x -o ../outputs --from-transcript      # skip ffmpeg+Whisper, re-run LLM only
../.venv/bin/python cli.py path/to/lecture.mp4 -o ../outputs --skip-llm   # stop after transcript

# frontend (run from frontend/)
npm install && npm run dev      # http://localhost:5173
npm run build                   # verifies the bundle compiles; no JS tests exist
```

`backend/.env` holds `GEMINI_API_KEY` (gitignored; template in `backend/.env.example`). `ffmpeg` must be on PATH.

## Architecture

**Pipeline** (`backend/app/pipeline/`) — pure functions, no FastAPI imports, so the CLI and the worker share them:
- `download.py` — yt-dlp, audio-only, size-capped. **SSRF guard**: `validate_url` (http(s), ports 80/443, no userinfo, host must resolve to global IPs) runs at submit *and* again at download; yt-dlp is restricted to `allowed_extractors=["default","-generic"]` and direct media links (`is_direct_media`) never reach it: `_download_direct` streams them itself, validating every redirect on the real GET and connecting to the exact IP that was checked (no second DNS lookup). Don't re-enable the generic extractor for arbitrary pages.
- `audio.py` — `extract_audio` (16 kHz WAV for Whisper), `compress_audio` (48 kbps AAC `audio.m4a` kept for playback).
- `transcribe.py` — Whisper, model cached; files longer than ~15 min are cut into 10-min pieces (`PIECE_SECONDS`) with offsets re-applied; `on_progress` is called between pieces and may raise (that's how cancel interrupts transcription).
- `chunking.py` — `chunk_lines` groups `Transcript.marked_lines()` ("[m:ss] text") without splitting lines, ~2250 words with overlap.
- `llm.py` — shared Gemini plumbing: `model_chain()` = `GEMINI_MODEL` + `GEMINI_FALLBACK_MODELS` with the **last model that answered moved to the front** (`_last_good`); `call()` tries each model once per pass, 2 passes; `generate_json()` re-prompts on invalid JSON. Default is `gemini-flash-lite-latest` because the flash tier 503s constantly on this key.
- `notes.py` — per-chunk calls run 3 at a time (`PARALLEL_CHUNKS`); `on_progress` is only called from the calling thread so it can raise to abort. Each cue gets `start` from the `[m:ss]` markers.
- `ask.py` — answers from the full marked transcript; returns `{answer, timestamps}`.
- `schema.py` — `NotesOutput` is the backend↔frontend contract; `CornellNote.start` is optional (older lectures lack it) and parsed by `parse_timestamp`. **The prompt in `notes.py` restates the schema; keep them in sync.**
- `export.py` — Markdown and Anki (tab-separated with `#separator/#html/#columns/#deck` headers, HTML-escaped).

**API + worker** (`backend/app/`):
- `auth.py` — scrypt password hashes, HS256 JWT (`typ: access`), plus job-scoped `typ: media` tokens for `/media/{id}?token=` because `<audio src>` can't send headers. Secret from `JWT_SECRET` or generated once into `DATA_DIR/.jwt_secret`. In-memory throttles (reset on restart): per IP and per account for login, per user and server-wide for jobs/ask. A `typ: device` token returned at sign-in gives a known browser its own login allowance, so strangers can't lock the owner out. `ALLOW_SIGNUP=first` (default) closes sign-ups after one account. **The first account to sign up claims all jobs with `user_id IS NULL`** (pre-auth data).
- `guard.py` — ASGI middleware that checks the token on `/upload` and caps body sizes *before* FastAPI parses (and spools) the body. New jobs must go through `main._create_job`, which holds a lock across the limit checks and the insert. ffmpeg on user files must keep `SAFE_INPUT` (`audio.py`): content-sniffed playlists can otherwise open other files.
- `main.py` — every job route depends on `current_user` and goes through `_get_job(job_id, user)`, which 404s for other users' jobs. Keep that pattern for new routes. `_require_capacity` caps active jobs per user.
- `jobs.py` — `ThreadPoolExecutor(max_workers=1)`. Cancel = `cancel_requested` flag checked by `_checkpoint()` between stages and inside every progress callback; queued jobs are cancelled immediately. A deleted row also counts as cancelled, and the worker removes its files. Retry = `requeue()`: a failed job that already has `transcript.json` goes back in the queue and `_run` skips straight to the notes (so write that file last, whole, and never for an empty transcript); it counts towards the same limits as a new lecture. **Disk policy**: the source upload is deleted right after audio extraction, the WAV after transcription; kept per lecture: `transcript.json`, `notes.json`, and `audio.m4a` (not for YouTube, which is played via embed). `sweep_expired()` runs hourly: deletes lectures older than `RETENTION_DAYS`, orphan dirs, and any upload whose job isn't mid-download/transcription.
- `db.py` — `User`, `Job` (`user_id`, `cancel_requested`, `has_audio`). `_migrate()` adds new `jobs` columns to existing SQLite files. `iso()` stamps naive SQLite datetimes as UTC — use it for any datetime you serialise.
- `config.py` — all env-driven settings; loads `backend/.env`.

**Frontend** (`frontend/src/`):
- `App.jsx` owns auth + job state. Signed out → `Landing` shows `AuthCard`; signed in → `IntakeCard` + `Library`. In flight → `ProcessingView` (3 s polling, Cancel button, cancelled state); `done` → `NotesView` (+ `QuizModal`). `#job=<id>` deep-links (also on `hashchange`). Any 401 from a non-auth route clears the token and returns to sign-in (`setUnauthorizedHandler`).
- `lib/api.js` — axios with bearer token from `localStorage` (`l2n.token`); `downloadExport` fetches exports as blobs because plain links can't carry the token.
- `NotesView` — tabs Notes / Transcript (`TranscriptPanel`) / Ask (`AskPanel`, chat state lifted into NotesView so it survives tab switches); `Player` exposes `seek(t)` via ref: YouTube embed seeked with iframe `postMessage` (`enablejsapi=1`, no YT script), otherwise `<audio>` from the media token URL. Recall mode ("Cover the notes"), exports (MD / print-PDF / Anki). Demo-only `job` extras: `code`, `heading`, `credit`, `duration`, `work`.
- `QuizModal` is a full-screen native `<dialog>`; it reshuffles options every round (models bias the answer position).
- `lib/format.js` — `parseServerDate` (still tolerant of zone-less timestamps), `formatClock`, etc.
- **Design: every page is a Cornell sheet.** `.wrap` > `.cornell` > `.cue` + `.note` puts questions left and answers right of one vertical line that runs unbroken from nav to footer. Keep blocks gapless (padding inside `.cue`/`.note`, never margins between `.cornell` blocks) or the line breaks. Cover blue `--color-cover` (an exam blue book) outside, white inside; `--color-pen` red only for marking and the video playhead; `--color-marker` yellow only for search matches. Content is STIX Two Text (`font-text`), interface is Archivo. No cards, shadows, pills, rounded corners or uppercase labels. Copy is plain sentences.
- `Timeline.jsx` is the lecture line: one tick per cue at the time it was taught, `scale` draws several lectures to the same scale, `work` is processing time. It's a keyboard slider. The gallery uses it for browsing, `NotesView` pins it as the scroll position and playhead (`Player`'s `onTime`, from YouTube `infoDelivery` messages or `<audio>`).
- Motion explains something or it isn't there: the lines draw once per visit, number/title/line travel between gallery and lecture (`withTransition`, View Transitions API), recall slips slide over the notes, quiz answers get ticked or struck. `prefers-reduced-motion` turns all of it off.
- Anything clickable shows it without hover: underlined (`.link`), a `.btn`, or a play mark. Rows that open a lecture use `.opens` (whole band is a click target and lights up) and also carry a real button, which is what keyboard and touch users get.
- Custom CSS classes live in `@layer components` so Tailwind utilities can override them.
- PDF export is `window.print()`; Tailwind v4 via `@tailwindcss/vite`, no `tailwind.config.js`.

## Testing notes

`tests/conftest.py`: `app_client` is an unauthenticated `TestClient` with `DATA_DIR` in a tmp dir, the `app` package force-reloaded (so `config` sees the env — mind module-level state), and `jobs.download_media / extract_audio / transcribe / compress_audio / generate_notes` replaced by fakes (download raises `DownloadError` for URLs containing "bad"). `main.validate_url` is patched to skip DNS. `client` is signed in as alice; `bob_headers` is a second user for isolation tests. The `gate` fixture is a `threading.Event` the fake transcriber waits on — `gate.clear()` holds a job in `transcribing` to test cancel/limits.

**Browser testing without touching real data:** the first signup claims all existing lectures, so for manual/Chrome tests copy `backend/data` somewhere, run a second backend with `DATA_DIR=<copy> CORS_ORIGINS=http://localhost:5174 uvicorn app.main:app --port 8001` and `VITE_API_URL=http://localhost:8001 npx vite --port 5174`, create the account with curl, and set `localStorage["l2n.token"]`.

## Gotchas

- Gemini flash models return 503 "high demand" often; the fallback chain exists for this. If every model fails, check which respond with a tiny probe before changing defaults (`gemini-2.5-*` are retired → 404).
- Roadmap says Claude API + pydub; the implementation uses Gemini + raw ffmpeg. Follow the code.
- Whisper `base` on Apple Silicon CPU is fast: on an M4 a 76-min lecture takes 2 min 12 s – 2 min 40 s end to end (Whisper + Gemini), ~0.03× real time; `small` took ~1.9× as long on a 46-min lecture.
- Whisper writes spoken course numbers as integers ("804", "1806"). `initial_prompt` doesn't fix that and measurably hurts `base` (higher WER vs MIT captions, 3–4× fewer segments); use `cli.py --correct 804=8.04` (`demo/prompts.json`). Details in `demo/README.md`.
- Whisper `base` peaks near 900 MB, so `render.yaml` pins Render's Standard plan (2 GB); Free and Starter have 512 MB.
- yt-dlp needs updating often (YouTube changes break old versions): `python -m pip install -U yt-dlp` is the first thing to try when link downloads start failing.
