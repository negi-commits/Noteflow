import { deviceId } from "@/server/device";
import { json, parseJson, route } from "@/server/http";
import { addPoint, PointIn } from "@/server/services/notes";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const { id } = await params;
  const device = deviceId(req);
  return json(await addPoint(id, device, await parseJson(req, PointIn)), 201);
});
