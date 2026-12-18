import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { saveSubscription, SubscriptionIn } from "@/server/services/push";

export const POST = route(async (req) => {
  const device = deviceId(req);
  await saveSubscription(device, await parseJson(req, SubscriptionIn));
  return json({ success: true }, 201);
});
