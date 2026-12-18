// Direct upload: the audio file is posted to this function (fine for clips
// under ~4 MB; on Vercel the request body limit is 4.5 MB). Longer recordings
// go through /api/transcribe/upload-url + /api/transcribe/from-storage.

import { ALLOWED_AUDIO_TYPES, baseAudioType, DeepgramError, transcribeBytes } from "@/server/deepgram";
import { deviceId } from "@/server/device";
import { HttpError, json, route } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_SIZE = 25 * 1024 * 1024;

export const POST = route(async (req) => {
  deviceId(req);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Expected multipart form data with a 'file' field.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "file: Field required");

  const type = baseAudioType(file.type);
  if (!ALLOWED_AUDIO_TYPES.has(type)) throw new HttpError(400, `Unsupported audio format: ${type}`);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length) throw new HttpError(400, "The uploaded recording is empty.");
  if (bytes.length > MAX_FILE_SIZE) throw new HttpError(413, "Audio file exceeds the 25 MB limit.");

  try {
    const { transcript, duration } = await transcribeBytes(bytes, type);
    return json({
      success: true,
      message: "Transcription completed successfully.",
      transcript,
      audio_seconds: duration,
    });
  } catch (err) {
    if (err instanceof DeepgramError) throw new HttpError(502, err.message);
    throw err;
  }
});
