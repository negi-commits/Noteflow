// Step 2 of the long-recording path: Deepgram transcribes the uploaded file by
// URL, then the file is deleted from storage.

import { z } from "zod";
import { DeepgramError, transcribeUrl } from "@/server/deepgram";
import { deviceId } from "@/server/device";
import { HttpError, json, parseJson, route } from "@/server/http";
import { createSignedReadUrl, devicePrefix, removeObject } from "@/server/storage";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({ path: z.string() });

export const POST = route(async (req) => {
  const device = deviceId(req);
  const { path } = await parseJson(req, Body);
  // Only allow this device's own uploads, e.g. "<device>/<uuid>.webm".
  const prefix = `${devicePrefix(device)}/`;
  if (!path.startsWith(prefix) || !/^[a-zA-Z0-9-]+\/[a-f0-9-]{36}\.[a-z0-9]{2,5}$/.test(path)) {
    throw new HttpError(404, "Recording not found.");
  }

  try {
    const url = await createSignedReadUrl(path);
    const { transcript, duration } = await transcribeUrl(url);
    return json({
      success: true,
      message: "Transcription completed successfully.",
      transcript,
      audio_seconds: duration,
    });
  } catch (err) {
    if (err instanceof DeepgramError) throw new HttpError(502, err.message);
    throw err;
  } finally {
    await removeObject(path);
  }
});
