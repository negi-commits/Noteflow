// Sends due meeting reminders. Replaces the old in-process APScheduler loop:
// a scheduler (Supabase pg_cron, or Vercel Cron on Pro) calls
// /api/cron/reminders every minute, and each call runs one sweep.
//
// Safe under overlapping runs: due reminders are *claimed* atomically
// (pending -> sending, FOR UPDATE SKIP LOCKED), so each is sent once.

import { db, pgTs } from "../db";
import { friendlyLocal } from "../time";
import { sendToDevice } from "./push";

// Don't fire reminders more than this far past due (avoids a burst of stale
// notifications after downtime) — same rule as the old backend.
const GRACE_MS = 6 * 60 * 60 * 1000;
const BATCH = 200;

export async function runReminderSweep() {
  const now = new Date();
  const graceStart = new Date(now.getTime() - GRACE_MS);

  const expired = await db()`
    update reminders set status = 'failed'
    where status in ('pending', 'sending') and reminder_time < ${pgTs(graceStart)}
    returning id`;

  const due = await db()<
    { id: string; meeting_id: string; device_id: string; offset_label: string | null }[]
  >`
    update reminders set status = 'sending'
    where id in (
      select id from reminders
      where status = 'pending'
        and reminder_time <= ${pgTs(now)} and reminder_time >= ${pgTs(graceStart)}
      order by reminder_time
      limit ${BATCH}
      for update skip locked
    )
    returning id, meeting_id, device_id, offset_label`;

  const summary = { due: due.length, sent: 0, failed: 0, cancelled: 0, expired: expired.length };

  for (const r of due) {
    const [m] = await db()<{ title: string; start_time: Date; timezone: string | null; status: string }[]>`
      select title, start_time, timezone, status from meetings where id = ${r.meeting_id}`;
    if (!m || m.status === "cancelled") {
      await db()`update reminders set status = 'cancelled' where id = ${r.id}`;
      summary.cancelled++;
      continue;
    }

    const when = friendlyLocal(new Date(m.start_time), m.timezone || "UTC");
    let delivered = 0;
    try {
      ({ sent: delivered } = await sendToDevice(r.device_id, {
        title: `Upcoming: ${m.title}`,
        body: `${r.offset_label || "Reminder"} — starts ${when}`,
        data: { meetingId: r.meeting_id, url: "/meetings" },
      }));
    } catch (err) {
      console.error(`Reminder ${r.id} dispatch error:`, err);
    }
    // "sent" only if at least one device actually accepted it.
    const status = delivered > 0 ? "sent" : "failed";
    await db()`update reminders set status = ${status}, sent_at = ${pgTs(new Date())} where id = ${r.id}`;
    summary[status]++;
  }

  if (summary.due || summary.expired) console.warn("Reminder sweep:", JSON.stringify(summary));
  return summary;
}
