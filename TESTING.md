# Testing NoteFlow

There are two parts: an automatic test of the server, and a short checklist for
the things only a real phone can do (microphone, speaker, notifications).

## 1. Automatic test (about 1 minute)

```bash
npm run test:live                           # tests the live site
npm run test:live -- http://localhost:3000  # tests your local `npm run dev`
```

It checks, against the real services:

- **Health:** database, push, Groq and Deepgram configured
- **Deepgram:** the spoken question (`/api/speak`), real speech → text, silence → empty
- **Long recordings:** upload to Supabase Storage → Deepgram → file deleted
- **AI (Groq):** note points, and "tomorrow at 11 am" found as a meeting at the right IST time
- **Notes:** create, rename, edit a point, list, hidden from other devices
- **Meetings:** scheduled the way **Approve** does it, reminder exactly 15 minutes before, cancel
- **Drafts** and **push subscriptions**
- **Security:** no device id → refused, bad input → 422, reminder cron needs its secret
- **Greeting:** correct for Indian time at every boundary

It uses its own test device and **deletes everything it creates**. A non-zero
exit code means something failed. To also run the reminder sweep, set
`CRON_SECRET` (the same value as on Vercel) before running.

## 2. Phone checklist (iPhone or Android)

Open the site from the **Home Screen icon** (iPhone needs this for notifications).
After every deploy, fully close the app (swipe it away) and reopen it.

| # | Do this | You should see / hear |
|---|---|---|
| 1 | Open the app | "Good morning / afternoon / evening, Sir" matching **India time**, and the big blue mic |
| 2 | **Settings → Enable notifications → Test** | A test notification pops up |
| 3 | Tap the big mic | Coloured dots, and a voice asks **"What is the subject, Sir?"** |
| 4 | Say a subject, e.g. "CRM update", then pause | Dots stretch while listening; recording **starts by itself** (red button, timer running) |
| 5 | Talk for ~20 s and include: *"let's have a review call tomorrow at 4 pm"* | Timer keeps running |
| 6 | Tap the red button | "Transcribing…" → "Writing your notes…" → review screen |
| 7 | Check the review screen | Your subject as the title, today's date/time, the points, and **"Schedule this meeting? … tomorrow 4:00 PM"** |
| 8 | Tap **Approve** | Card turns green: "Scheduled · reminder 15 min before" |
| 9 | Use **Edit / Keep / Delete** on a point, then **Keep all & save** | Note appears under **Notes** |
| 10 | Open **Meetings** | The approved meeting is listed with "Reminder 15 minutes before" |
| 11 | Record again, say a meeting, tap **Decline** | It is **not** added to Meetings |
| 12 | Record 2–3 clips in a row | Every one transcribes (no "recorded silence" message) |
| 13 | Start a note, close the app mid-review, reopen | "You have an unfinished meeting note" → **Continue draft** restores it |
| 14 | Approve a meeting **~20 minutes ahead** ("a quick call in 20 minutes") and close the app | A notification arrives **15 minutes before** it starts |

If step 4 never starts recording, tap the dots to finish the subject (or **Skip
subject**). If step 12 shows "recorded silence", fully close and reopen the app,
and tell us which step it happened on.
