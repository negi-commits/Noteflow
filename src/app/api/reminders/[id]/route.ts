import { deviceId } from "@/server/device";
import { noContent, route } from "@/server/http";
import { cancelReminder } from "@/server/services/meetings";

export const DELETE = route<{ id: string }>(async (req, { params }) => {
  const { id } = await params;
  await cancelReminder(id, deviceId(req));
  return noContent();
});
