import { deviceId } from "@/server/device";
import { noContent, route } from "@/server/http";
import { deleteDraft } from "@/server/services/drafts";

export const DELETE = route<{ id: string }>(async (req, { params }) => {
  const { id } = await params;
  await deleteDraft(id, deviceId(req));
  return noContent();
});
