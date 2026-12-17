# NoteFlow — AI Meeting Notes (mobile-first)

Record meetings → transcribe with **Deepgram** → generate structured note points →
keep/delete each point → save searchable notes. Schedule meetings and get
**push reminders** even when the app is closed. Built mobile-first as an
installable PWA.

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind.
- **Backend:** FastAPI + SQLAlchemy (SQLite by default, Postgres/Supabase-ready),
  APScheduler (reminders), Web Push (VAPID).
- **Speech-to-text:** Deepgram (`nova-2`), via its raw REST endpoint (no SDK).
- **AI note generation:** Groq `openai/gpt-oss-120b` (transcript → Decision/
  Action/Deadline points). No OpenAI required.
- **Auth:** none yet. Data is scoped per device via a local device id
  (`X-Device-Id`). This is the prototype's ownership boundary — not secure
  cross-device sync.

---

## The brief (what was asked for)

NoteFlow was built to this requirement:

> A **mobile-first AI meeting assistant**. On the phone, the user opens a
> screen, enters the meeting **subject**, **records** their voice, gets a
> **transcript**, and the AI turns it into clean **note points**. The user can
> **keep, edit or delete each point** individually, or keep/delete them all.
> Drafts should **save automatically** so nothing is lost. Users can schedule
> **meeting reminders** that fire as **push notifications on the phone even when
> the app is closed**. Mobile-first UI with a bottom nav.

**Constraints that shaped the build:**
- **Keep Groq** for transcription and note generation (do not swap to OpenAI).
- **No login** for the prototype — identify users per device instead.
- Designed to move from local **SQLite** to **Supabase/Postgres** later.

**Added during development (also implemented):**
- **Set a reminder by voice** — speak it, AI extracts the title + date/time.
- **5-minute idle auto-save** — a note/draft saves itself after 5 min of no input.
- **Supabase-ready storage** — switch databases with one env var.

## What's built, and where it lives in the code

| What the user asked for | Where it's implemented |
| --- | --- |
| Voice capture wizard (subject → record → transcript → points) | [`src/app/voice/page.tsx`](src/app/voice/page.tsx) |
| Recording (pause/resume, waveform, mic handling) | `RecordingStep` in `src/app/voice/page.tsx` |
| Speech → text (Deepgram REST) | [`backend/app/services/transcription_service.py`](backend/app/services/transcription_service.py) |
| Transcript → Decision/Action/Deadline points | [`backend/app/services/ai_notes_service.py`](backend/app/services/ai_notes_service.py) |
| Per-point keep/edit/delete, Keep All / Delete All | `ReviewStep` in `src/app/voice/page.tsx` |
| Saved, editable notes | [`src/app/notes/page.tsx`](src/app/notes/page.tsx), `backend/app/routes/notes.py` |
| Auto-saving drafts (local) + "Continue draft" | [`src/lib/idb.ts`](src/lib/idb.ts), `src/components/DraftRecovery.tsx` |
| **5-min idle auto-save** | [`src/lib/useIdleAutosave.ts`](src/lib/useIdleAutosave.ts) (used in voice + notes) |
| Meetings: schedule/edit/complete/delete | [`src/app/meetings/page.tsx`](src/app/meetings/page.tsx), `backend/app/routes/meetings.py` |
| Reminders fire when app is closed | [`backend/app/services/reminder_service.py`](backend/app/services/reminder_service.py) (APScheduler sweep) |
| Push notifications (Web Push / VAPID) | [`backend/app/services/notification_service.py`](backend/app/services/notification_service.py), `src/lib/push.ts`, `public/sw.js` |
| **Set a reminder by voice** | `VoiceMeetingModal` in `src/app/meetings/page.tsx` → `backend/app/services/ai_meeting_service.py` (`POST /meetings/parse`) |
| Mobile bottom nav / PWA shell | `src/components/BottomNav.tsx`, `src/components/MobileShell.tsx`, `src/app/layout.tsx` |
| Per-device identity (no auth) | [`src/lib/device.ts`](src/lib/device.ts), `backend/app/deps.py` (`X-Device-Id`) |
| Data models / tables | [`backend/app/models.py`](backend/app/models.py) |
| Swap SQLite ↔ Supabase | [`backend/app/database.py`](backend/app/database.py), `backend/app/config.py` |

**Where notes are saved (data flow):**
1. **While capturing** — every edit is written every ~0.5s to the phone's
   **IndexedDB** (`noteflow` DB: `drafts` + `audio` stores). Powers draft
   recovery and the 5-min idle auto-save.
2. **On save** — kept points, meetings and reminders are sent to the backend and
   stored in the **database** (SQLite file `backend/noteflow.db` by default, or
   Supabase/Postgres when `DATABASE_URL` is set), scoped by device id.

```
ai-notes/
├─ src/                      # Next.js frontend (App Router)
│  ├─ app/                   #   pages: dashboard, voice, notes, meetings, settings
│  ├─ components/            #   nav, shell, modals
│  └─ lib/                   #   api client, device id, IndexedDB, push, idle-autosave
├─ backend/                  # FastAPI backend
│  └─ app/
│     ├─ routes/             #   notes, meetings, reminders, drafts, push, transcription
│     ├─ services/           #   AI notes, AI meeting-parse, reminders, notifications
│     ├─ models.py           #   SQLAlchemy tables
│     └─ database.py         #   engine (SQLite or Supabase/Postgres)
└─ public/                   # manifest + service worker (PWA/push)
```

---

## 1. Backend

```bash
cd backend
python -m venv venv           # if you don't already have one
venv\Scripts\activate         # Windows   (source venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
```

Set your API keys in `backend/.env`:

```
DEEPGRAM_API_KEY=your_deepgram_key_here   # speech-to-text
GROQ_API_KEY=your_groq_key_here           # AI note generation
```

(See `backend/.env.example` for all settings.)

Run it (port 8001, reachable from your phone on the same Wi-Fi):

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

On first start it creates `noteflow.db` (SQLite) and a `vapid_private.pem`
keypair for push. Health check: http://localhost:8001/health

### Switch to Postgres / Supabase
Set `DATABASE_URL` in `backend/.env` to your Supabase connection string
(Supabase → **Connect → Connection string → URI**, Transaction or Session
pooler), then restart. Tables are created automatically on startup. The
`psycopg` driver is already in `requirements.txt`, and any URL scheme
(`postgres://`, `postgresql://`, `postgresql+psycopg://`) is accepted.

## 2. Frontend

```bash
npm install
npm run dev
```

Open http://localhost:3000 (the app opens straight on the dashboard — no login).

The browser only ever talks to the Next.js site: Next proxies `/api/*` and
`/health` to the backend at `BACKEND_ORIGIN` (default `http://localhost:8001`).
One origin means no CORS and no mixed-content problems, locally or deployed.

## 3. Using it on a phone

1. Run both servers with `--host 0.0.0.0` (backend) — Next dev already binds all
   interfaces and prints a `Network:` URL.
2. On your phone (same Wi-Fi), open `http://<PC-LAN-IP>:3000`.
3. **Install:** Android Chrome → "Add to Home screen". iPhone Safari → Share →
   "Add to Home Screen" (required before iOS allows push).
4. **Notifications:** Settings → Enable notifications → Test. Reminders are sent
   from the backend scheduler, so they arrive even when the app is closed.

> Push needs HTTPS except on `localhost`. For real push on a phone over LAN
> (plain http), use a tunnel such as `ngrok`/Cloudflare Tunnel to get HTTPS, or
> deploy. Recording also needs HTTPS or localhost (browser mic policy).

## 4. Deploy (Vercel frontend + Render backend)

Vercel runs the Next.js frontend. The FastAPI backend can't run there: its
reminder scheduler is a background job that must stay running, so it goes on an
always-on host. [`render.yaml`](render.yaml) sets it up on Render
(`backend/Procfile` also works on Railway).

**Backend (Render):** New → Blueprint → pick this repo, then fill in the env vars:

| Variable | Value |
| --- | --- |
| `DEEPGRAM_API_KEY` | your Deepgram key |
| `GROQ_API_KEY` | your Groq key |
| `DATABASE_URL` | Supabase connection string (pooler URI, `?sslmode=require`) |
| `VAPID_SUBJECT` | `mailto:you@example.com` |
| `VAPID_PRIVATE_KEY` | base64 of `backend/vapid_private.pem` (keeps existing phone subscriptions valid) |

Copy the VAPID key to your clipboard without printing it (PowerShell, in the
project folder):
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("backend\vapid_private.pem")) | Set-Clipboard`

> Render's free plan sleeps after ~15 min idle, and a sleeping server sends no
> reminders. `render.yaml` uses the paid `starter` plan for that reason.

**Frontend (Vercel):** import the repo (framework auto-detected as Next.js),
add `BACKEND_ORIGIN` = your Render URL (e.g. `https://noteflow-api.onrender.com`),
and deploy. The proxy target is baked in at build time, so **redeploy after
changing it**. No secrets go on Vercel.

Check it worked: `https://<your-app>.vercel.app/health` should return
`"status": "healthy"` from the backend.

## Features

- **Voice capture wizard:** meeting subject → record (pause/resume/stop,
  waveform, mic-permission handling) → editable transcript → AI points.
- **Per-point Keep / Delete / Edit** with Pending/Kept/Deleted status, plus
  **Keep All & Save** / **Delete All** (confirmed). Only kept points are saved.
- **Automatic drafts** in IndexedDB with autosave + "Continue draft" recovery;
  recorded audio is persisted locally the moment you stop.
- **5-minute idle auto-save:** if you stop interacting for 5 minutes, the note is
  saved automatically (voice review and manual composer).
- **Meetings & reminders:** schedule, edit, complete, delete; multiple reminder
  timings; UTC storage with your local timezone.
- **Set a reminder by voice:** tap **Speak** on Meetings, say it (e.g. "remind me
  to call the client tomorrow at 3pm"), and Groq extracts the title + time and
  pre-fills the form to confirm.
- **PWA** with manifest, service worker and Web Push.

## Security note
Keep your real Groq key only in `backend/.env` (gitignored). It is never exposed
to the browser. If a key has been shared or committed anywhere, rotate it in the
Groq console.

## API (all under `/api`, require `X-Device-Id` header)
`POST /transcribe` · `POST /notes/generate` · `POST|GET /notes` ·
`GET|PUT|DELETE /notes/{id}` · `PATCH /notes/{id}/points/{pid}` ·
`POST|GET /meetings` · `GET|PUT|DELETE /meetings/{id}` ·
`POST /meetings/{id}/complete` · `POST /meetings/parse` (voice → meeting) ·
`GET /reminders` · `POST|GET|DELETE /drafts` ·
`GET /push/public-key` · `POST /push/subscribe` · `POST /push/unsubscribe` ·
`POST /push/test`
