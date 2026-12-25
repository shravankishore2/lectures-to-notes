# Lecture to Notes

![The demo gallery: three MIT OpenCourseWare lectures, each drawn as a line with a tick for every question, to the same time scale](docs/screenshots/gallery.jpg)

**Live demo: [https://notes.68-233-96-25.sslip.io/guest](https://notes.68-233-96-25.sslip.io/guest?k=sh48YXkAWVfNIDpfO9vBSVqjnc4HoXIt)**: a read-only gallery of three openly licensed MIT OpenCourseWare lectures, processed once with the real pipeline (see [Live demo](#live-demo)).

Upload a lecture recording **or paste a link** (YouTube, Vimeo, most lecture platforms, or a direct media URL) and get a **Cornell notes sheet** where every cue links back to the moment it was taught, a **summary**, a **practice quiz**, a searchable **transcript**, and an **"Ask the lecture"** chat, exportable as Markdown, PDF, or Anki flashcards.

## Measured

Full pipeline (`cli.py`: ffmpeg → Whisper `base` on CPU → Gemini `gemini-flash-lite-latest`), Apple M4 laptop, 2026-12-25; these are the runs behind the live demo:

| Lecture | Audio | Wall time | Output |
|---|---|---|---|
| MIT 8.04 Quantum Physics I, lecture 1 | 76 min | **2 min 12 s** | 43 cues, 28 quiz questions |
| MIT 6.006 Introduction to Algorithms, lecture 1 | 46 min | 1 min 8 s | 19 cues, 13 questions |
| MIT 18.06 Linear Algebra, lecture 1 | 40 min | 58 s | 17 cues, 12 questions |

The same three took 2 min 40 s, 1 min 38 s and 1 min 17 s on 2026-10-07, so a run can take up to about 45% longer than these. Most of the time is Whisper; Gemini is a few calls per lecture (one per ~2,250-word part, 3 in parallel, plus the summary). **76 backend tests** (`pytest`, ~8 s) cover the pipeline stages and the API with Whisper, ffmpeg and Gemini mocked.

### Whisper `base` vs `small`

6.006 lecture 1 (46 min), same M4, 2026-10-07, end to end, transcript corrections on, no `initial_prompt`. Word error rate is against MIT's human English captions on the official YouTube upload, both sides lowercased with punctuation and filler words removed (`um`, `uh`, …, as the pipeline did then).

| Model | Lecture length | End-to-end time | WER vs captions | Segments | Visible differences |
|---|---|---|---|---|---|
| `base` | 45:32 | 1 min 38 s (1 min 9 s on 2026-10-06) | 7.4% | 551 | Drops short phrases ("an algorithm is really", "so you can't"); "proof" for "prove". Gets "Demaine" right |
| `small` | 45:32 | 3 min 2 s | 6.5% | 591 | Keeps more of what was said; of 113 wording differences from `base`, the captions agree with `small` in 44 and with `base` in 23. Hears "Demaine" as "domain" and once invents a phrase ("rive what am I no") |

`small` is ~1.9× slower here for ~1 point lower WER; the demo uses `base` (`WHISPER_MODEL` selects it). Both write spoken course numbers as integers ("804" for 8.04, "1806" for 18.06), which a Whisper `initial_prompt` did not fix: with a prompt, `base` got *worse* (WER 7.4% → 11.7% here, 10.1% → 13.0% on 8.04, and 3–4× fewer, coarser segments). Course numbers are fixed with whole-word transcript corrections instead (`cli.py --correct 804=8.04`, per lecture in [`demo/prompts.json`](demo/prompts.json)).

<table><tr>
<td><img src="docs/screenshots/cornell-notes.jpg" alt="Cornell sheet: questions with timestamps on the left, notes on the right, the lecture's timeline above and its video beside"></td>
<td><img src="docs/screenshots/quiz.jpg" alt="Quiz: a multiple-choice question answered and marked"></td>
</tr><tr>
<td><img src="docs/screenshots/recall-mode.jpg" alt="Recall mode: notes covered until you answer the question and uncover them"></td>
<td align="center"><img src="docs/screenshots/mobile-gallery.jpg" alt="The demo gallery at phone width" width="260"></td>
</tr></table>

## Architecture

```
 lecture.mp4 ─┐
              ├─▶ ffmpeg ──▶ 16 kHz WAV ──▶ Whisper (10-min pieces) ──▶ timestamped transcript
 YouTube URL ─┘ (yt-dlp, audio only)                                          │
                                                          chunks with [m:ss] markers, 3 in parallel
                                                                               │
                                                               Gemini (JSON mode, model fallback)
                                                                               │
                                                     pydantic-validated notes.json (cue → start time)
                                                                               │
                                        React UI: Cornell sheet + player · transcript · ask · quiz · exports
```

| Layer | Stack |
|---|---|
| Ingestion | file upload, or [yt-dlp](https://github.com/yt-dlp/yt-dlp) fetching the audio-only stream from a link (public addresses only) |
| Transcription | ffmpeg, [openai-whisper](https://github.com/openai/whisper) (`base`, CPU), long files in 10-minute pieces |
| Notes / Q&A | Gemini via `google-genai`, pydantic v2 validation, retry + sticky model fallback |
| API | FastAPI, SQLite + SQLAlchemy, email/password accounts (scrypt + JWT), single-worker background thread |
| Frontend | React 19, Vite, Tailwind v4, react-dropzone, axios |
| Deploy | Docker → Render (backend), Vercel (frontend) |

## Features

- **Cornell sheet** with a timeline of the lecture (a tick for every question, at the moment it was taught) and **recall mode** (notes covered until you uncover them, the Cornell self-test step).
- **Jump to the moment**: each cue has a `▶ 12:05` chip that seeks the embedded YouTube video, or the stored audio for uploads.
- **Transcript tab** with search and clickable timestamps.
- **Ask the lecture**: questions answered only from the transcript, with links to the supporting moments.
- **Quiz** with keyboard controls, options reshuffled every round, missed-question review and "retry the ones I missed".
- **Exports**: Markdown, print-to-PDF, and Anki (`File → Import` picks up deck and columns automatically).
- **Accounts**: every lecture is private to its owner. The first account created also claims any lectures made before accounts existed.
- **Retry** without uploading again when only the note-writing failed: the transcript is kept.
- **Cancel** a lecture at any stage; **housekeeping** deletes the original upload once transcribed and removes lectures after `RETENTION_DAYS`.

## Run locally

Prerequisites: Python 3.12+, Node 20+, `ffmpeg` on PATH (`brew install ffmpeg`), a Gemini API key.

```bash
# backend
cd backend
python -m venv ../.venv && source ../.venv/bin/activate
python -m pip install -r requirements-dev.txt
cp .env.example .env          # put your GEMINI_API_KEY in it
uvicorn app.main:app --reload --port 8000

# frontend (another terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173 → create an account on the landing page
```

Pipeline only, no server:

```bash
cd backend
python cli.py path/to/lecture.mp4 -o ../outputs     # → outputs/transcript.json, notes.json, notes.md
python cli.py x -o ../outputs --from-transcript     # re-run just the LLM stage
python cli.py lecture.mp4 -o ../outputs --whisper-model small --correct 804=8.04 \
    --initial-prompt "Welcome to 8.04, Quantum Physics I"   # model, transcript fixes, optional Whisper hint
```

Tests (`cd backend && pytest`): 76 tests, including one per attack in `tests/test_security.py`. Pipeline stages are mocked, so no Whisper, network or API key is needed (the disguised-file tests use ffmpeg and are skipped without it).

## Live demo

[https://notes.68-233-96-25.sslip.io/guest](https://notes.68-233-96-25.sslip.io/guest?k=sh48YXkAWVfNIDpfO9vBSVqjnc4HoXIt) is a **read-only** build of the same React app: no backend, no uploads, no Gemini calls.

- **Content**: three lectures from [MIT OpenCourseWare](https://ocw.mit.edu), each under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): Prof. Allan Adams, [8.04 Quantum Physics I, Lecture 1](https://ocw.mit.edu/courses/8-04-quantum-physics-i-spring-2013/resources/lecture-1/) (Spring 2013); Dr. Jason Ku, [6.006 Introduction to Algorithms, Lecture 1](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/resources/lecture-1-algorithms-and-computation/) (Spring 2020); Prof. Gilbert Strang, [18.06 Linear Algebra, Lecture 1](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/resources/lecture-1-the-geometry-of-linear-equations/) (Spring 2010). Each was downloaded from the archive.org link on its OCW page and run through `cli.py` once. The page credits each lecture and its licence, and plays the official MIT OpenCourseWare YouTube upload, so cue timestamps seek the real video.
- **What works**: Cornell sheet, ▶ timestamp links, recall mode, transcript search, quiz, Markdown/PDF/Anki export. Uploading and *Ask the lecture* are switched off with a note: transcription runs Whisper on your own CPU and the notes use your own Gemini key, so the app is meant to run locally (the demo server has 1 GB of RAM, and open uploads would spend one person's API quota).
- **How it's built**: `npm run build:demo` (`frontend/vite.demo.config.js`) aliases `../lib/api` to `src/demo/api.js`, which serves the pre-processed lectures, so `NotesView`, `Player`, `TranscriptPanel` and `QuizModal` run unchanged. The JS, CSS and lecture data are inlined into a single `index.html` (~630 KB, ~170 KB gzipped).
- **How it's served**: Caddy serves that one file as static content (no app process) at `/guest?k=<key>` only; every other path is 404, `robots.txt` disallows everything, and responses carry `X-Robots-Tag: noindex` and `Referrer-Policy: strict-origin` (the key never leaves in a Referer header). The key lives only on the server; `python3 guest.py rotate` issues a new one (the old link stops working), `show` prints it, `off` disables the link, each followed by a graceful Caddy reload. Setup and redeploy: [`demo/`](demo/).

Generated notes are machine-written and can contain mistakes; they are not endorsed by MIT or the instructors.

## API

All routes except `/health`, `/auth/*` and `/media/*` need `Authorization: Bearer <token>`. Other users' lectures return 404.

| Method | Path | Description |
|---|---|---|
| `POST` | `/auth/signup`, `/auth/login` | `{email, password}` → `{token, user}` (throttled per IP) |
| `GET` | `/auth/me` | current user |
| `POST` | `/upload` | multipart `file` → 202 job; 415 unsupported, 400 empty, 413 too big, 429 too many active jobs |
| `POST` | `/upload-url` | `{url}` → 202 job; 400 for non-public / non-http(s) links |
| `GET` | `/status/{id}` | `queued → [downloading →] transcribing → processing → done \| error \| cancelled`, plus `stage` text |
| `POST` | `/jobs/{id}/cancel` | stop a queued or running lecture |
| `POST` | `/jobs/{id}/retry` | write the notes again from the saved transcript after a failure (`can_retry` in the status); 409 if there's nothing to retry |
| `GET` / `DELETE` | `/jobs`, `/jobs/{id}` | your library / delete (stops it first if running) |
| `GET` | `/notes/{id}` · `/notes/{id}/markdown` · `/notes/{id}/anki` | notes JSON and exports |
| `GET` | `/transcript/{id}` | timestamped segments |
| `POST` | `/ask/{id}` | `{question, history}` → `{answer, timestamps}` |
| `GET` | `/media-token/{id}` → `/media/{id}?token=` | short-lived, lecture-scoped URL for the audio player (supports Range) |

Notes schema (`backend/app/pipeline/schema.py`):

```json
{
  "topic": "string",
  "summary": "string",
  "cornell_notes": [{ "cue": "string", "note": "string", "start": 74.0 }],
  "mcqs": [{ "question": "string", "options": ["A", "B", "C", "D"], "answer": "exact option text" }]
}
```

## Configuration (`backend/.env`)

| Var | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | required |
| `GEMINI_MODEL` | `gemini-flash-lite-latest` | primary model |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.5-flash-lite,gemini-3.6-flash,gemini-3.5-flash` | tried when the primary fails; the last model that worked is tried first next time |
| `WHISPER_MODEL` | `base` | `tiny`/`base`/`small`/`medium` |
| `WHISPER_INITIAL_PROMPT` | unset | vocabulary hint passed to Whisper for every lecture (the CLI's `--initial-prompt` overrides it). Measured to hurt `base` accuracy; see [Measured](#measured) |
| `JWT_SECRET` | auto-generated into `DATA_DIR/.jwt_secret` | **set this in production** |
| `TOKEN_TTL_HOURS` | `336` | sign-in lifetime |
| `ALLOW_SIGNUP` | `first` | `first` closes sign-ups once one account exists; `true` lets anyone join; `false` closes them |
| `TRUSTED_PROXY_HOPS` | `0` | reverse proxies in front of the app, so per-IP limits see real client addresses |
| `RETENTION_DAYS` | `30` | delete lectures older than this (`0` = never) |
| `MAX_ACTIVE_JOBS_PER_USER` | `3` | in-flight lectures per account |
| `MAX_JOBS_PER_DAY` / `MAX_JOBS_PER_DAY_TOTAL` | `20` / `50` | new lectures per day, per account / whole server |
| `MAX_QUESTIONS_PER_DAY_TOTAL` | `500` | "Ask the lecture" questions per day, whole server |
| `MAX_UPLOAD_MB` | `500` | caps uploads and link downloads |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | frontend origins |
| `DATA_DIR` | `backend/data` | uploads, outputs, `jobs.db`, JWT secret |

Frontend: `VITE_API_URL` (default `http://localhost:8000`).

## Security notes

- Link downloads: only `http(s)` on ports 80/443, hostnames must resolve to public IPs (blocks localhost, LAN, cloud metadata), yt-dlp is limited to its known-site extractors, and direct media links have every redirect hop validated. DNS rebinding between the check and the fetch is still theoretically possible; run the backend without access to sensitive internal services.
- Passwords are hashed with scrypt; tokens are HS256 JWTs. Login/signup are rate-limited in memory (per process).
- Tokens live in `localStorage`, so keep the frontend free of third-party scripts.

## Deploy

- **Backend → Render**: `render.yaml` defines a Docker web service with a disk at `/data`. Set `GEMINI_API_KEY`, `JWT_SECRET` and `CORS_ORIGINS` (your Vercel URL). Whisper `base` peaks near 900 MB, so it needs the Standard plan (2 GB); Free and Starter both have 512 MB.
- **Frontend → Vercel**: root directory `frontend`, env `VITE_API_URL=https://<your-render-service>.onrender.com`.

## Project layout

```
backend/
  app/main.py            routes          app/auth.py    accounts, JWT, throttle
  app/jobs.py            worker, cancel, cleanup, retention sweep
  app/db.py              User + Job models, tiny column migration
  app/pipeline/          download → audio → transcribe → chunking → notes / ask (llm.py) → export
  cli.py                 run the pipeline on one file
  tests/                 pytest (pipeline + API)
frontend/src/
  App.jsx                auth + job state machine, #job=<id> deep links
  components/            Landing, AuthCard, IntakeCard, ProcessingView, NotesView, Player,
                         TranscriptPanel, AskPanel, QuizModal, Library, Nav
  demo/                  read-only demo: DemoApp (gallery), api.js stand-in, lectures + data/
demo/                    build_data.py (CLI outputs → demo data), Caddy site, guest.py, deploy.sh
```

## License

Code: [MIT](LICENSE) © 2026 Shravan Kishore.

The demo content in `frontend/src/demo/data/` (transcripts and generated notes of MIT OpenCourseWare lectures) is **not** MIT-licensed: it is derived from material © MIT under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) and shared under the same licence, with attribution as listed in [Live demo](#live-demo).
