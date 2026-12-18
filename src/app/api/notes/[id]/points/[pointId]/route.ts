import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { PointUpdate, updatePoint } from "@/server/services/notes";

export const PATCH = route<{ id: string; pointId: string }>(async (req, { params }) => {
  const { id, pointId } = await params;
  const device = deviceId(req);
  return json(await updatePoint(id, pointId, device, await parseJson(req, PointUpdate)));
});
