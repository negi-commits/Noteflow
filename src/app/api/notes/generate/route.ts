import { z } from "zod";
import { AiInputError, generatePoints } from "@/server/ai";
import { deviceId } from "@/server/device";
import { HttpError, json, parseJson, route } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

const GenerateRequest = z.object({
  transcript: z.string().min(1),
  subject: z.string().nullish(),
});

export const POST = route(async (req) => {
  deviceId(req);
  const body = await parseJson(req, GenerateRequest);
  try {
    const { points, model } = await generatePoints(body.transcript, body.subject);
    return json({ subject: body.subject ?? null, points, model });
  } catch (err) {
    if (err instanceof AiInputError) throw new HttpError(400, err.message);
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, `AI generation failed: ${(err as Error).message}`);
  }
});
