# NoteFlow — AI Meeting Notes (mobile-first)

Record meetings → transcribe with **Deepgram** → generate structured note points →
keep/delete each point → save searchable notes. Schedule meetings and get
**push reminders** even when the app is closed. Built mobile-first as an
installable PWA.

**One Next.js app, one Vercel deployment.** The UI and the API live together:
pages in `src/app/*`, API route handlers in `src/app/api/*`, server logic in
`src/server/*`. There is no separate backend service.

- **App:** Next.js 15 (App Router), React 19, TypeScript, Tailwind.
- **Database:** Supabase Postgres via [`postgres`](https://github.com/porsager/postgres).
- **Speech-to-text:** Deepgram (`nova-2`), plain REST calls (no SDK).
- **AI notes / voice reminders:** Groq `openai/gpt-oss-120b`, plain REST calls.
- **Push:** Web Push (VAPID) via `web-push`.
- **Reminder scheduler:** Supabase `pg_cron` calls `/api/cron/reminders` every minute.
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
- **Groq** for AI note generation (no OpenAI). Speech-to-text later moved to
  **Deepgram**, called through its REST endpoint without an SDK.
- **No login** for the prototype — identify users per device instead.
- Persistent storage in **Supabase/Postgres**.
- Deployable as a **single Next.js project on Vercel** (the original FastAPI
  backend was migrated into Next.js route handlers).

**Added during development (also implemented):**
- **Voice-first, minimal input** — tap the mic, NoteFlow asks "What is the
  subject, Sir?", you answer by voice and the recording starts by itself. Date
  and time are captured automatically; notes are written automatically.
- **AI-scheduled meetings** — meetings mentioned in a recording ("review call
  Monday at 4") are offered for Approve / Decline during review; approving
  schedules them with a push reminder 15 minutes before.
- **5-minute idle auto-save** — a note/draft saves itself after 5 min of no input.
- **Long recordings** — files over Vercel's upload limit go via Supabase Storage.

## What's built, and where it lives in the code

| Feature | UI | Server |
| --- | --- | --- |
| Home = record button: spoken subject → auto-record → auto notes | [`components/VoiceFlow.tsx`](src/components/VoiceFlow.tsx) (used by `/` and `/voice`) | — |
| Speech → text | `VoiceFlow.tsx` | [`api/transcribe`](src/app/api/transcribe/route.ts), [`server/deepgram.ts`](src/server/deepgram.ts) |
| Long recordings (> ~4 MB) | `transcribe()` in [`lib/api.ts`](src/lib/api.ts) | [`api/transcribe/upload-url`](src/app/api/transcribe/upload-url/route.ts), [`from-storage`](src/app/api/transcribe/from-storage/route.ts), [`server/storage.ts`](src/server/storage.ts) |
| Transcript → points + title + meeting suggestions | `ReviewStep` in `VoiceFlow.tsx` | [`api/notes/generate`](src/app/api/notes/generate/route.ts), [`server/ai.ts`](src/server/ai.ts) |
| Approve / Decline suggested meetings (15-min reminder) | `ReviewStep` in `VoiceFlow.tsx` | [`api/meetings`](src/app/api/meetings/route.ts) |
| Saved, editable notes | [`src/app/notes/page.tsx`](src/app/notes/page.tsx) | [`api/notes/*`](src/app/api/notes), [`services/notes.ts`](src/server/services/notes.ts) |
| Auto-saving drafts + "Continue draft" | [`lib/idb.ts`](src/lib/idb.ts), `DraftRecovery.tsx` | [`api/drafts/*`](src/app/api/drafts), [`services/drafts.ts`](src/server/services/drafts.ts) |
| 5-min idle auto-save | [`lib/useIdleAutosave.ts`](src/lib/useIdleAutosave.ts) | — |
| Upcoming meetings (list + cancel) | [`src/app/meetings/page.tsx`](src/app/meetings/page.tsx) | [`api/meetings/*`](src/app/api/meetings), [`api/reminders/*`](src/app/api/reminders), [`services/meetings.ts`](src/server/services/meetings.ts) |
| Push notifications | [`lib/push.ts`](src/lib/push.ts), [`public/sw.js`](public/sw.js) | [`api/push/*`](src/app/api/push), [`server/push.ts`](src/server/push.ts) |
| Reminders fire when the app is closed | — | [`api/cron/reminders`](src/app/api/cron/reminders/route.ts), [`services/reminderSweep.ts`](src/server/services/reminderSweep.ts) |
| Server status (Settings page) | [`src/app/settings/page.tsx`](src/app/settings/page.tsx) | [`/health`](src/app/health/route.ts) |
| Per-device identity (no auth) | [`lib/device.ts`](src/lib/device.ts) | [`server/device.ts`](src/server/device.ts) |

**Where notes are saved (data flow):**
1. **While capturing** — every edit is written every ~0.5s to the phone's
   **IndexedDB** (`noteflow` DB: `drafts` + `audio` stores). Powers draft
   recovery and the 5-min idle auto-save.
2. **On save** — kept points, meetings and reminders go to the API and are
   stored in **Supabase Postgres**, scoped by device id.

```
ai-notes/
├─ src/
│  ├─ app/                 # pages: dashboard, voice, notes, meetings, settings
│  │  ├─ api/              #   route handlers (the backend)
│  │  └─ health/           #   GET /health
│  ├─ server/              # server-only logic: db, AI, Deepgram, push, storage
│  │  └─ services/         #   notes, meetings, drafts, push, reminder sweep
│  ├─ components/          # nav, shell, modals
│  └─ lib/                 # api client, device id, IndexedDB, push, idle-autosave
└─ public/                 # manifest + service worker (PWA/push)
```

---

## Run it locally

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open http://localhost:3000 (the app opens straight on the dashboard — no login).
Local dev uses the same Supabase database as production (or point
`DATABASE_URL` at a separate dev database).

The tables already exist in Supabase. On a brand-new database, create them
with the schema the app expects: `notes`, `note_points`, `meetings`,
`reminders`, `drafts`, `push_subscriptions` (see `src/server/services/*` for
the columns used).

## Environment variables

| Variable | Required | What it's for |
| --- | --- | --- |
| `DATABASE_URL` | yes | Supabase Postgres URI (transaction pooler, port 6543) |
| `DEEPGRAM_API_KEY` | yes | Speech-to-text |
| `GROQ_API_KEY` | yes | AI note points + voice reminders |
| `VAPID_PRIVATE_KEY` | for push | VAPID private key (PEM text, base64 of the PEM file, or raw base64url) |
| `VAPID_SUBJECT` | for push | `mailto:you@example.com` |
| `CRON_SECRET` | for reminders | Bearer token the scheduler must send to `/api/cron/reminders` |
| `SUPABASE_URL` | for long recordings | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | for long recordings | Supabase → Project Settings → API keys (server-only!) |
| `GROQ_CHAT_MODEL` | no | Defaults to `openai/gpt-oss-120b` |

None of these are `NEXT_PUBLIC_`; they stay on the server.

## Deploy to Vercel (single project)

1. Import the GitHub repo in Vercel (framework: Next.js, auto-detected).
2. **Settings → Environment Variables:** add every variable above (Production).
   Tip: paste the contents of your `.env.local` into the first "Key" field —
   Vercel splits it into separate variables.
3. Deploy, then open `https://<your-app>.vercel.app/health`. It should show
   `"status": "healthy"` and `"database": true`.

**Reminder scheduler.** Vercel has no always-on process, and Vercel Cron on the
Hobby plan runs at most once a day. Reminders are therefore driven by
**Supabase `pg_cron`**, which POSTs to `/api/cron/reminders` every minute with
`Authorization: Bearer <CRON_SECRET>` (the secret is kept in Supabase Vault as
`noteflow_cron_secret`). If you change `CRON_SECRET` on Vercel, update the Vault
secret too. On a Vercel Pro plan you could use Vercel Cron instead (it sends the
same header).

**Vercel limits handled in code:**
- Request bodies are capped at 4.5 MB (~3 min of audio), so bigger recordings
  upload straight to a private Supabase Storage bucket (`recordings`, created
  automatically) and Deepgram transcribes them by signed URL; the file is
  deleted afterwards.
- AI and transcription routes set `maxDuration = 60` seconds.

## Using it on a phone

1. Open your Vercel URL (HTTPS is required for the mic and for push).
2. **Install:** Android Chrome → "Add to Home screen". iPhone Safari → Share →
   "Add to Home Screen", then open it from that icon (iOS only allows push for
   installed web apps, iOS 16.4+).
3. **Notifications:** Settings → Enable notifications → Test.

## Features

- **One-tap capture:** tap the mic → NoteFlow asks the subject out loud → say
  it → recording starts automatically (pause/resume, tap to stop) → transcript
  and AI points are produced automatically. Date/time are recorded for you.
- **Meetings scheduled by AI:** while you review the points, NoteFlow shows any
  meeting it heard ("Schedule *Client review call* on Mon 21 Dec, 4:00 PM?").
  Approve schedules it with a reminder 15 minutes before; Decline drops it.
- **Per-point Keep / Delete / Edit** with Pending/Kept/Deleted status, plus
  **Keep All & Save** / **Delete All** (confirmed). Only kept points are saved.
- **Automatic drafts** in IndexedDB with autosave + "Continue draft" recovery;
  recorded audio is persisted locally the moment you stop.
- **5-minute idle auto-save:** if you stop interacting for 5 minutes, the note is
  saved automatically (voice review and manual composer).
- **Upcoming meetings:** the Meetings tab lists only upcoming meetings, each with
  its reminder status; cancel one with the bin icon. Stored in UTC, shown in
  your local time zone.
- **PWA** with manifest, service worker and Web Push.

## Security note
All keys live only in server environment variables (`.env.local` locally,
Vercel env vars in production) — never in the browser and never in git. The
Supabase service-role key bypasses database security, so treat it like a
password. If a key has been shared or committed anywhere, rotate it.

## API (under `/api`, require `X-Device-Id` header unless noted)
`POST /transcribe` · `POST /transcribe/upload-url` · `POST /transcribe/from-storage` ·
`POST /notes/generate` · `POST|GET /notes` · `GET|PUT|DELETE /notes/{id}` ·
`POST /notes/{id}/points` · `PATCH /notes/{id}/points/{pid}` ·
`POST|GET /meetings` · `GET|PUT|DELETE /meetings/{id}` ·
`POST /meetings/{id}/complete` · `POST /meetings/parse` (voice → meeting) ·
`GET /reminders` · `DELETE /reminders/{id}` · `POST|GET /drafts` · `DELETE /drafts/{id}` ·
`GET /push/public-key` (no header) · `POST /push/subscribe` · `POST /push/unsubscribe` ·
`POST /push/test` · `GET|POST /cron/reminders` (Bearer `CRON_SECRET`, no device header) ·
`GET /health` (outside `/api`, no header)
