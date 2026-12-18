// Text-to-speech with Deepgram (Aura): GET /api/speak?text=...  -> audio/mpeg
// Used for NoteFlow's spoken questions ("What is the subject, Sir?").
// Responses are cached by the browser and Vercel's CDN, so a fixed phrase is
// generated once, not on every tap.

import { DeepgramError, synthesize } from "@/server/deepgram";
import { deviceId } from "@/server/device";
import { HttpError, route } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_CHARS = 300;

export const GET = route(async (req) => {
  deviceId(req);
  const text = (new URL(req.url).searchParams.get("text") ?? "").trim();
  if (!text) throw new HttpError(400, "Nothing to say.");
  if (text.length > MAX_CHARS) throw new HttpError(400, `Text is longer than ${MAX_CHARS} characters.`);

  try {
    const audio = await synthesize(text);
    return new Response(audio, {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=86400, s-maxage=2592000, immutable",
      },
    });
  } catch (err) {
    if (err instanceof DeepgramError) throw new HttpError(502, err.message);
    throw err;
  }
});
