import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { removeSubscription, UnsubscribeIn } from "@/server/services/push";

export const POST = route(async (req) => {
  const device = deviceId(req);
  const { endpoint } = await parseJson(req, UnsubscribeIn);
  await removeSubscription(device, endpoint);
  return json({ success: true });
});
