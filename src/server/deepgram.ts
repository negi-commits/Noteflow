// Speech-to-text via Deepgram's REST endpoint (no SDK, plain fetch).
//   POST https://api.deepgram.com/v1/listen  Authorization: Token <key>
// Either the raw audio bytes are the body, or JSON {"url": ...} pointing at a
// file Deepgram downloads itself (used for long recordings in Supabase Storage).

import { env } from "./env";

export class DeepgramError extends Error {}

const LISTEN_URL = "https://api.deepgram.com/v1/listen";
const PARAMS = new URLSearchParams({
  model: "nova-2", // general-purpose model
  smart_format: "true", // punctuation, capitalisation, numerals
  punctuate: "true",
  detect_language: "true", // handle Hindi / Hinglish / other languages
});

async function listen(body: BodyInit, contentType: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${LISTEN_URL}?${PARAMS}`, {
      method: "POST",
      headers: { Authorization: `Token ${env.deepgramKey()}`, "Content-Type": contentType },
      body,
    });
  } catch (err) {
    throw new DeepgramError(`Could not reach Deepgram: ${(err as Error).message}`);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = data?.err_msg || data?.reason || data?.message || `HTTP ${res.status}`;
    throw new DeepgramError(`Deepgram error (${res.status}): ${detail}`);
  }

  const channel = data?.results?.channels?.[0];
  const alt = channel?.alternatives?.[0];
  if (!alt) throw new DeepgramError("Deepgram returned no transcript.");
  const transcript = String(alt.transcript ?? "").trim();
  // Diagnostics for empty transcripts (silence vs. language vs. format).
  console.warn(
    `Deepgram ok: chars=${transcript.length} confidence=${alt.confidence} ` +
      `duration=${data?.metadata?.duration}s detected_language=${channel?.detected_language}`
  );
  return transcript;
}

export function transcribeBytes(bytes: Uint8Array, contentType: string) {
  console.warn(
    `Transcribe: ${bytes.length} bytes, content-type=${contentType}, ` +
      `first-bytes=${Buffer.from(bytes.subarray(0, 12)).toString("hex")}`
  );
  return listen(bytes as unknown as BodyInit, contentType || "audio/webm");
}

export function transcribeUrl(url: string) {
  console.warn("Transcribe: by URL (Supabase Storage)");
  return listen(JSON.stringify({ url }), "application/json");
}

// Audio types the recorder can produce (and Deepgram accepts).
export const ALLOWED_AUDIO_TYPES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/mpga",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/flac",
  "audio/ogg",
]);

/** "audio/webm;codecs=opus" -> "audio/webm" */
export const baseAudioType = (t: string | null | undefined) =>
  (t ?? "").split(";")[0].trim().toLowerCase();
