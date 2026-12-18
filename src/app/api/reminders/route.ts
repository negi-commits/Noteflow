import { deviceId } from "@/server/device";
import { json, route } from "@/server/http";
import { listUpcomingReminders } from "@/server/services/meetings";

export const GET = route(async (req) => json(await listUpcomingReminders(deviceId(req))));
