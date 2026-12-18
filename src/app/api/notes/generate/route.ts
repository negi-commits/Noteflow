import { z } from "zod";
import { AiInputError, generatePoints } from "@/server/ai";
import { deviceId } from "@/server/device";
import { HttpError, json, parseJson, route } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

const GenerateRequest = z.object({
  transcript: z.string().min(1),
  subject: z.string().nullish(),
  // Used to resolve "tomorrow at 3" into real dates for meeting suggestions.
  now: z.string().nullish(),
  timezone: z.string().nullish(),
});

export const POST = route(async (req) => {
  deviceId(req);
  const body = await parseJson(req, GenerateRequest);
  try {
    const { points, model, title, meetings } = await generatePoints(body.transcript, body.subject, {
      now: body.now,
      timezone: body.timezone,
    });
    return json({ subject: body.subject ?? null, points, model, title, meetings });
  } catch (err) {
    if (err instanceof AiInputError) throw new HttpError(400, err.message);
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, `AI generation failed: ${(err as Error).message}`);
  }
});
