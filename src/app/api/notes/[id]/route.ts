import { deviceId } from "@/server/device";
import { json, noContent, parseJson, route } from "@/server/http";
import { deleteNote, getNote, NoteUpdate, updateNote } from "@/server/services/notes";

type P = { id: string };

export const GET = route<P>(async (req, { params }) => {
  const { id } = await params;
  return json(await getNote(id, deviceId(req)));
});

export const PUT = route<P>(async (req, { params }) => {
  const { id } = await params;
  const device = deviceId(req);
  return json(await updateNote(id, device, await parseJson(req, NoteUpdate)));
});

export const DELETE = route<P>(async (req, { params }) => {
  const { id } = await params;
  await deleteNote(id, deviceId(req));
  return noContent();
});
