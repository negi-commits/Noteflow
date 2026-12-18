// Meetings + their reminders. Mirrors the old FastAPI behaviour: reminder fire
// times are start_time minus minutes_before, rebuilt whenever reminders are
// sent on update.

import type postgres from "postgres";
import { z } from "zod";
import { db, isoZ, newId, pgTs } from "../db";
import { HttpError } from "../http";
import { parseIso, reminderLabel } from "../time";

const ReminderIn = z.object({
  minutes_before: z.number().int(),
  label: z.string().nullish(),
});

export const MeetingCreate = z.object({
  title: z.string(),
  description: z.string().default(""),
  start_time: z.string(),
  end_time: z.string().nullish(),
  timezone: z.string().default("UTC"),
  location: z.string().default(""),
  meeting_link: z.string().default(""),
  reminders: z.array(ReminderIn).default([]),
});

export const MeetingUpdate = z.object({
  title: z.string().nullish(),
  description: z.string().nullish(),
  start_time: z.string().nullish(),
  end_time: z.string().nullish(),
  timezone: z.string().nullish(),
  location: z.string().nullish(),
  meeting_link: z.string().nullish(),
  status: z.enum(["scheduled", "completed", "cancelled"]).nullish(),
  reminders: z.array(ReminderIn).nullish(),
});

type MeetingRow = {
  id: string;
  device_id: string;
  title: string;
  description: string | null;
  start_time: Date;
  end_time: Date | null;
  timezone: string | null;
  location: string | null;
  meeting_link: string | null;
  status: string;
  created_at: Date | null;
};
type ReminderRow = {
  id: string;
  meeting_id: string;
  reminder_time: Date;
  offset_label: string | null;
  status: string;
  sent_at: Date | null;
};

function serialize(m: MeetingRow, reminders: ReminderRow[]) {
  return {
    id: m.id,
    title: m.title,
    description: m.description ?? "",
    start_time: isoZ(m.start_time),
    end_time: isoZ(m.end_time),
    timezone: m.timezone || "UTC",
    location: m.location ?? "",
    meeting_link: m.meeting_link ?? "",
    status: m.status,
    created_at: isoZ(m.created_at),
    reminders: reminders.map((r) => ({
      id: r.id,
      reminder_time: isoZ(r.reminder_time),
      offset_label: r.offset_label ?? "",
      status: r.status,
      sent_at: isoZ(r.sent_at),
    })),
  };
}

async function remindersFor(meetingIds: string[]) {
  const byMeeting = new Map<string, ReminderRow[]>();
  if (!meetingIds.length) return byMeeting;
  const rows = await db()<ReminderRow[]>`
    select id, meeting_id, reminder_time, offset_label, status, sent_at from reminders
    where meeting_id in ${db()(meetingIds)} order by reminder_time asc`;
  for (const r of rows) {
    const list = byMeeting.get(r.meeting_id) ?? [];
    list.push(r);
    byMeeting.set(r.meeting_id, list);
  }
  return byMeeting;
}

async function owned(meetingId: string, device: string): Promise<MeetingRow> {
  const [m] = await db()<MeetingRow[]>`
    select * from meetings where id = ${meetingId} and device_id = ${device}`;
  if (!m) throw new HttpError(404, "Meeting not found.");
  return m;
}

type Tx = postgres.TransactionSql;

/** Replace a meeting's reminders with a fresh set computed from `start`. */
async function writeReminders(
  tx: Tx,
  meetingId: string,
  device: string,
  start: Date,
  reminders: z.infer<typeof ReminderIn>[]
) {
  await tx`delete from reminders where meeting_id = ${meetingId}`;
  for (const r of reminders) {
    const fireAt = new Date(start.getTime() - Math.max(0, r.minutes_before) * 60_000);
    await tx`
      insert into reminders (id, meeting_id, device_id, reminder_time, offset_label, status)
      values (${newId()}, ${meetingId}, ${device}, ${pgTs(fireAt)},
              ${r.label || reminderLabel(r.minutes_before)}, 'pending')`;
  }
}

export async function getMeeting(meetingId: string, device: string) {
  const m = await owned(meetingId, device);
  return serialize(m, (await remindersFor([m.id])).get(m.id) ?? []);
}

export async function listMeetings(device: string) {
  const rows = await db()<MeetingRow[]>`
    select * from meetings where device_id = ${device} order by start_time asc`;
  const rem = await remindersFor(rows.map((m) => m.id));
  return rows.map((m) => serialize(m, rem.get(m.id) ?? []));
}

export async function createMeeting(device: string, body: z.infer<typeof MeetingCreate>) {
  const start = parseIso(body.start_time, "start_time");
  const end = body.end_time ? parseIso(body.end_time, "end_time") : null;
  const id = newId();
  const now = pgTs(new Date());
  await db().begin(async (tx) => {
    await tx`
      insert into meetings (id, device_id, title, description, start_time, end_time, timezone,
                            location, meeting_link, status, created_at, updated_at)
      values (${id}, ${device}, ${body.title}, ${body.description}, ${pgTs(start)},
              ${end ? pgTs(end) : null}, ${body.timezone || "UTC"}, ${body.location},
              ${body.meeting_link}, 'scheduled', ${now}, ${now})`;
    await writeReminders(tx, id, device, start, body.reminders);
  });
  return getMeeting(id, device);
}

export async function updateMeeting(
  meetingId: string,
  device: string,
  body: z.infer<typeof MeetingUpdate>
) {
  const m = await owned(meetingId, device);
  const changes: Record<string, string | null> = {};
  if (body.title != null) changes.title = body.title;
  if (body.description != null) changes.description = body.description;
  if (body.timezone != null) changes.timezone = body.timezone;
  if (body.location != null) changes.location = body.location;
  if (body.meeting_link != null) changes.meeting_link = body.meeting_link;
  if (body.status != null) changes.status = body.status;

  let start = new Date(m.start_time);
  if (body.start_time != null) {
    start = parseIso(body.start_time, "start_time");
    changes.start_time = pgTs(start);
  }
  if (body.end_time != null) {
    // An empty string clears the end time.
    changes.end_time = body.end_time ? pgTs(parseIso(body.end_time, "end_time")) : null;
  }
  changes.updated_at = pgTs(new Date());

  await db().begin(async (tx) => {
    await tx`update meetings set ${tx(changes)} where id = ${m.id}`;
    // Rebuild reminders whenever the client sends a set, relative to the
    // (possibly new) start time.
    if (body.reminders != null) await writeReminders(tx, m.id, device, start, body.reminders);
  });
  return getMeeting(m.id, device);
}

export async function completeMeeting(meetingId: string, device: string) {
  const m = await owned(meetingId, device);
  await db()`
    update meetings set status = 'completed', updated_at = ${pgTs(new Date())}
    where id = ${m.id}`;
  return getMeeting(m.id, device);
}

export async function deleteMeeting(meetingId: string, device: string) {
  const m = await owned(meetingId, device);
  await db()`delete from meetings where id = ${m.id}`; // reminders cascade
}

// ---- Reminders --------------------------------------------------------------

export async function listUpcomingReminders(device: string) {
  const rows = await db()<
    {
      id: string;
      meeting_id: string;
      title: string;
      reminder_time: Date;
      start_time: Date;
      offset_label: string | null;
    }[]
  >`
    select r.id, r.meeting_id, m.title, r.reminder_time, m.start_time, r.offset_label
    from reminders r join meetings m on m.id = r.meeting_id
    where r.device_id = ${device} and r.status = 'pending' and m.status = 'scheduled'
      and r.reminder_time >= ${pgTs(new Date())}
    order by r.reminder_time asc`;
  return rows.map((r) => ({
    id: r.id,
    meetingId: r.meeting_id,
    meetingTitle: r.title,
    reminderTime: isoZ(r.reminder_time),
    meetingStart: isoZ(r.start_time),
    label: r.offset_label,
  }));
}

export async function cancelReminder(reminderId: string, device: string) {
  const res = await db()`
    update reminders set status = 'cancelled'
    where id = ${reminderId} and device_id = ${device} returning id`;
  if (!res.length) throw new HttpError(404, "Reminder not found.");
}
