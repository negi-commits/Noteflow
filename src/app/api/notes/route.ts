import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { createNote, listNotes, NoteCreate } from "@/server/services/notes";

export const GET = route(async (req) => json(await listNotes(deviceId(req))));

export const POST = route(async (req) => {
  const device = deviceId(req);
  const body = await parseJson(req, NoteCreate);
  return json(await createNote(device, body), 201);
});
