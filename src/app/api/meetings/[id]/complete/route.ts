import { deviceId } from "@/server/device";
import { json, route } from "@/server/http";
import { completeMeeting } from "@/server/services/meetings";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const { id } = await params;
  return json(await completeMeeting(id, deviceId(req)));
});
