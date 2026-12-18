import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { DraftIn, listDrafts, upsertDraft } from "@/server/services/drafts";

export const GET = route(async (req) => json(await listDrafts(deviceId(req))));

export const POST = route(async (req) => {
  const device = deviceId(req);
  return json(await upsertDraft(device, await parseJson(req, DraftIn)));
});
