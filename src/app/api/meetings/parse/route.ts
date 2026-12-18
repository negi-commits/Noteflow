import { z } from "zod";
import { AiInputError, parseMeeting } from "@/server/ai";
import { deviceId } from "@/server/device";
import { HttpError, json, parseJson, route } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

const MeetingParseIn = z.object({
  transcript: z.string(),
  now: z.string(),
  timezone: z.string().default("UTC"),
});

// Turn a spoken instruction into a structured meeting + reminder (not saved).
export const POST = route(async (req) => {
  deviceId(req);
  const body = await parseJson(req, MeetingParseIn);
  try {
    return json(await parseMeeting(body.transcript, body.now, body.timezone));
  } catch (err) {
    if (err instanceof AiInputError) throw new HttpError(400, err.message);
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, `Voice parsing failed: ${(err as Error).message}`);
  }
});
