// Server-side copy of an in-progress capture (the live autosave is IndexedDB
// on the device; the app deletes the server copy when a note is finished).

import { z } from "zod";
import { db, isoZ, newId, pgTs } from "../db";
import { HttpError } from "../http";

export const DraftIn = z.object({
  id: z.string().nullish(),
  subject: z.string().default(""),
  meeting_date: z.string().default(""),
  meeting_time: z.string().default(""),
  participants: z.string().default(""),
  category: z.string().default(""),
  description: z.string().default(""),
  workflow_stage: z.string().default("subject"),
  transcript: z.string().default(""),
  edited_transcript: z.string().default(""),
  points_json: z.string().default("[]"),
  recording_available: z.boolean().default(false),
});

type DraftRow = {
  id: string;
  device_id: string;
  subject: string | null;
  meeting_date: string | null;
  meeting_time: string | null;
  participants: string | null;
  category: string | null;
  description: string | null;
  workflow_stage: string | null;
  transcript: string | null;
  edited_transcript: string | null;
  points_json: string | null;
  recording_available: number | null;
  last_saved_at: Date | null;
};

function serialize(d: DraftRow) {
  return {
    id: d.id,
    subject: d.subject ?? "",
    meeting_date: d.meeting_date ?? "",
    meeting_time: d.meeting_time ?? "",
    participants: d.participants ?? "",
    category: d.category ?? "",
    description: d.description ?? "",
    workflow_stage: d.workflow_stage || "subject",
    transcript: d.transcript ?? "",
    edited_transcript: d.edited_transcript ?? "",
    points_json: d.points_json || "[]",
    recording_available: Boolean(d.recording_available),
    last_saved_at: isoZ(d.last_saved_at),
  };
}

/** Create or update a draft (idempotent on id). */
export async function upsertDraft(device: string, body: z.infer<typeof DraftIn>) {
  const id = body.id || newId();
  const [existing] = await db()<{ device_id: string }[]>`select device_id from drafts where id = ${id}`;
  if (existing && existing.device_id !== device) throw new HttpError(404, "Draft not found.");

  const now = pgTs(new Date());
  const fields = {
    subject: body.subject,
    meeting_date: body.meeting_date,
    meeting_time: body.meeting_time,
    participants: body.participants,
    category: body.category,
    description: body.description,
    workflow_stage: body.workflow_stage,
    transcript: body.transcript,
    edited_transcript: body.edited_transcript,
    points_json: body.points_json,
    recording_available: body.recording_available ? 1 : 0,
    last_saved_at: now,
  };
  if (existing) {
    await db()`update drafts set ${db()(fields)} where id = ${id}`;
  } else {
    await db()`insert into drafts ${db()({ id, device_id: device, created_at: now, ...fields })}`;
  }
  const [row] = await db()<DraftRow[]>`select * from drafts where id = ${id}`;
  return serialize(row);
}

export async function listDrafts(device: string) {
  const rows = await db()<DraftRow[]>`
    select * from drafts where device_id = ${device} order by last_saved_at desc`;
  return rows.map(serialize);
}

export async function deleteDraft(draftId: string, device: string) {
  const res = await db()`delete from drafts where id = ${draftId} and device_id = ${device} returning id`;
  if (!res.length) throw new HttpError(404, "Draft not found.");
}
