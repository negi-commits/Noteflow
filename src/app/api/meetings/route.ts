import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { createMeeting, listMeetings, MeetingCreate } from "@/server/services/meetings";

export const GET = route(async (req) => json(await listMeetings(deviceId(req))));

export const POST = route(async (req) => {
  const device = deviceId(req);
  return json(await createMeeting(device, await parseJson(req, MeetingCreate)), 201);
});
