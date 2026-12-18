import { HttpError, json, route } from "@/server/http";
import { vapidPublicKey } from "@/server/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const key = vapidPublicKey();
  if (!key) throw new HttpError(503, "Push notifications are not configured.");
  return json({ publicKey: key });
});
