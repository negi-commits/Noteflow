// Step 1 of the long-recording path: hand the browser a signed URL so it can
// upload the audio straight to Supabase Storage (bypassing Vercel's 4.5 MB limit).

import { z } from "zod";
import { ALLOWED_AUDIO_TYPES, baseAudioType } from "@/server/deepgram";
import { newId } from "@/server/db";
import { deviceId } from "@/server/device";
import { HttpError, json, parseJson, route } from "@/server/http";
import { createSignedUploadUrl, devicePrefix, extensionFor } from "@/server/storage";

export const runtime = "nodejs";

const Body = z.object({ contentType: z.string() });

export const POST = route(async (req) => {
  const device = deviceId(req);
  const { contentType } = await parseJson(req, Body);
  const type = baseAudioType(contentType);
  if (!ALLOWED_AUDIO_TYPES.has(type)) throw new HttpError(400, `Unsupported audio format: ${type}`);

  const path = `${devicePrefix(device)}/${newId()}.${extensionFor(type)}`;
  const uploadUrl = await createSignedUploadUrl(path);
  return json({ uploadUrl, path });
});
