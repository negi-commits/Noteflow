// Notes + note points. Same tables, rules and response shape as the old
// FastAPI backend (NoteOut), with timestamps now serialised as UTC "...Z".

import { z } from "zod";
import { db, isoZ, newId, pgTs } from "../db";
import { HttpError } from "../http";

export const PointStatus = z.enum(["pending", "kept", "deleted"]);
const NoteSource = z.enum(["voice", "manual", "meeting"]);

export const PointIn = z.object({
  content: z.string(),
  status: PointStatus.default("kept"),
  sort_order: z.number().int().default(0),
});

export const NoteCreate = z.object({
  title: z.string().default("Untitled note"),
  source: NoteSource.default("manual"),
  original_transcript: z.string().default(""),
  edited_transcript: z.string().default(""),
  summary: z.string().default(""),
  points: z.array(PointIn).default([]),
});

export const NoteUpdate = z.object({
  title: z.string().nullish(),
  edited_transcript: z.string().nullish(),
  summary: z.string().nullish(),
});

export const PointUpdate = z.object({
  content: z.string().nullish(),
  status: PointStatus.nullish(),
});

type NoteRow = {
  id: string;
  title: string;
  source: string;
  original_transcript: string | null;
  edited_transcript: string | null;
  summary: string | null;
  created_at: Date | null;
  updated_at: Date | null;
};
type PointRow = { id: string; note_id: string; content: string; status: string; sort_order: number | null };

function serialize(n: NoteRow, points: PointRow[]) {
  return {
    id: n.id,
    title: n.title,
    source: n.source,
    original_transcript: n.original_transcript ?? "",
    edited_transcript: n.edited_transcript ?? "",
    summary: n.summary ?? "",
    created_at: isoZ(n.created_at),
    updated_at: isoZ(n.updated_at),
    points: points.map((p) => ({
      id: p.id,
      content: p.content,
      status: p.status,
      sort_order: p.sort_order ?? 0,
    })),
  };
}

async function pointsFor(noteIds: string[]): Promise<Map<string, PointRow[]>> {
  const byNote = new Map<string, PointRow[]>();
  if (!noteIds.length) return byNote;
  const rows = await db()<PointRow[]>`
    select id, note_id, content, status, sort_order from note_points
    where note_id in ${db()(noteIds)}
    order by sort_order asc, created_at asc`;
  for (const r of rows) {
    const list = byNote.get(r.note_id) ?? [];
    list.push(r);
    byNote.set(r.note_id, list);
  }
  return byNote;
}

async function ownedNote(noteId: string, device: string): Promise<NoteRow> {
  const [note] = await db()<NoteRow[]>`
    select * from notes where id = ${noteId} and device_id = ${device}`;
  if (!note) throw new HttpError(404, "Note not found.");
  return note;
}

export async function getNote(noteId: string, device: string) {
  const note = await ownedNote(noteId, device);
  return serialize(note, (await pointsFor([note.id])).get(note.id) ?? []);
}

export async function listNotes(device: string) {
  const notes = await db()<NoteRow[]>`
    select * from notes where device_id = ${device} order by updated_at desc`;
  const points = await pointsFor(notes.map((n) => n.id));
  return notes.map((n) => serialize(n, points.get(n.id) ?? []));
}

export async function createNote(device: string, body: z.infer<typeof NoteCreate>) {
  const id = newId();
  const now = pgTs(new Date());
  await db().begin(async (tx) => {
    await tx`
      insert into notes (id, device_id, title, source, original_transcript,
                         edited_transcript, summary, created_at, updated_at)
      values (${id}, ${device}, ${body.title || "Untitled note"}, ${body.source},
              ${body.original_transcript}, ${body.edited_transcript}, ${body.summary},
              ${now}, ${now})`;
    for (const [i, p] of body.points.entries()) {
      await tx`
        insert into note_points (id, note_id, content, status, sort_order, created_at, updated_at)
        values (${newId()}, ${id}, ${p.content}, ${p.status}, ${p.sort_order || i}, ${now}, ${now})`;
    }
  });
  return getNote(id, device);
}

export async function updateNote(noteId: string, device: string, body: z.infer<typeof NoteUpdate>) {
  const note = await ownedNote(noteId, device);
  const changes: Record<string, string> = {};
  if (body.title != null) changes.title = body.title;
  if (body.edited_transcript != null) changes.edited_transcript = body.edited_transcript;
  if (body.summary != null) changes.summary = body.summary;
  if (Object.keys(changes).length) {
    changes.updated_at = pgTs(new Date());
    await db()`update notes set ${db()(changes)} where id = ${note.id}`;
  }
  return getNote(note.id, device);
}

export async function deleteNote(noteId: string, device: string) {
  const note = await ownedNote(noteId, device);
  await db()`delete from notes where id = ${note.id}`; // points cascade
}

export async function addPoint(noteId: string, device: string, body: z.infer<typeof PointIn>) {
  const note = await ownedNote(noteId, device);
  const [{ count }] = await db()<{ count: number }[]>`
    select count(*)::int as count from note_points where note_id = ${note.id}`;
  const now = pgTs(new Date());
  await db()`
    insert into note_points (id, note_id, content, status, sort_order, created_at, updated_at)
    values (${newId()}, ${note.id}, ${body.content}, ${body.status},
            ${body.sort_order || count}, ${now}, ${now})`;
  return getNote(note.id, device);
}

export async function updatePoint(
  noteId: string,
  pointId: string,
  device: string,
  body: z.infer<typeof PointUpdate>
) {
  const note = await ownedNote(noteId, device);
  const changes: Record<string, string> = {};
  if (body.content != null) changes.content = body.content;
  if (body.status != null) changes.status = body.status;
  changes.updated_at = pgTs(new Date());
  const updated = await db()`
    update note_points set ${db()(changes)}
    where id = ${pointId} and note_id = ${note.id} returning id`;
  if (!updated.length) throw new HttpError(404, "Point not found.");
  return getNote(note.id, device);
}
