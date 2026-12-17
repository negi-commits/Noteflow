# NoteFlow — AI Meeting Notes (mobile-first)

Record meetings → transcribe with **Groq** → generate structured note points →
keep/delete each point → save searchable notes. Schedule meetings and get
**push reminders** even when the app is closed. Built mobile-first as an
installable PWA.

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind.
- **Backend:** FastAPI + SQLAlchemy (SQLite by default, Postgres/Supabase-ready),
  APScheduler (reminders), Web Push (VAPID).
- **AI:** Groq — `whisper-large-v3-turbo` (speech-to-text) and
  `openai/gpt-oss-120b` (transcript → points). No OpenAI required.
- **Auth:** none yet. Data is scoped per device via a local device id
  (`X-Device-Id`). This is the prototype's ownership boundary — not secure
  cross-device sync.

---

## 1. Backend

```bash
cd backend
python -m venv venv           # if you don't already have one
venv\Scripts\activate         # Windows   (source venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
```

Set your Groq key in `backend/.env`:

```
Groq_API_KEY=your_groq_key_here
```

Run it (port 8001, reachable from your phone on the same Wi-Fi):

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

On first start it creates `noteflow.db` (SQLite) and a `vapid_private.pem`
keypair for push. Health check: http://localhost:8001/health

### Switch to Postgres / Supabase
Set `DATABASE_URL` in `backend/.env`, e.g.
`DATABASE_URL=postgresql+psycopg://user:pass@host:5432/dbname`
(install `psycopg[binary]`), then restart. Tables are created automatically.

## 2. Frontend

```bash
npm install
npm run dev
```

Open http://localhost:3000 (the app opens straight on the dashboard — no login).

The frontend finds the API automatically: it calls port **8001** on whatever
host you load it from, so opening `http://<your-PC-LAN-IP>:3000` from a phone
just works. To override, set `NEXT_PUBLIC_API_URL` in `.env.local`.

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

## Features

- **Voice capture wizard:** meeting subject → record (pause/resume/stop,
  waveform, mic-permission handling) → editable transcript → AI points.
- **Per-point Keep / Delete / Edit** with Pending/Kept/Deleted status, plus
  **Keep All & Save** / **Delete All** (confirmed). Only kept points are saved.
- **Automatic drafts** in IndexedDB with autosave + "Continue draft" recovery;
  recorded audio is persisted locally the moment you stop.
- **Meetings & reminders:** schedule, edit, complete, delete; multiple reminder
  timings; UTC storage with your local timezone.
- **PWA** with manifest, service worker and Web Push.

## Security note
Keep your real Groq key only in `backend/.env` (gitignored). It is never exposed
to the browser. If a key has been shared or committed anywhere, rotate it in the
Groq console.

## API (all under `/api`, require `X-Device-Id` header)
`POST /transcribe` · `POST /notes/generate` · `POST|GET /notes` ·
`GET|PUT|DELETE /notes/{id}` · `PATCH /notes/{id}/points/{pid}` ·
`POST|GET /meetings` · `GET|PUT|DELETE /meetings/{id}` ·
`POST /meetings/{id}/complete` · `GET /reminders` · `POST|GET|DELETE /drafts` ·
`GET /push/public-key` · `POST /push/subscribe` · `POST /push/unsubscribe` ·
`POST /push/test`
