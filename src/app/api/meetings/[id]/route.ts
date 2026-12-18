import { deviceId } from "@/server/device";
import { json, noContent, parseJson, route } from "@/server/http";
import { deleteMeeting, getMeeting, MeetingUpdate, updateMeeting } from "@/server/services/meetings";

type P = { id: string };

export const GET = route<P>(async (req, { params }) => {
  const { id } = await params;
  return json(await getMeeting(id, deviceId(req)));
});

export const PUT = route<P>(async (req, { params }) => {
  const { id } = await params;
  const device = deviceId(req);
  return json(await updateMeeting(id, device, await parseJson(req, MeetingUpdate)));
});

export const DELETE = route<P>(async (req, { params }) => {
  const { id } = await params;
  await deleteMeeting(id, deviceId(req));
  return noContent();
});
