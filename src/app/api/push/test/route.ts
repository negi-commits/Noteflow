import { deviceId } from "@/server/device";
import { HttpError, json, route } from "@/server/http";
import { pushAvailable } from "@/server/push";
import { sendToDevice } from "@/server/services/push";

export const runtime = "nodejs";

export const POST = route(async (req) => {
  const device = deviceId(req);
  if (!pushAvailable()) throw new HttpError(503, "Push notifications are not configured.");
  const { sent, total } = await sendToDevice(device, {
    title: "NoteFlow test notification",
    body: "Push notifications are working on this device. 🎉",
    data: { url: "/" },
  });
  if (!total) throw new HttpError(404, "No push subscription registered on this device.");
  return json({ success: true, sent });
});
