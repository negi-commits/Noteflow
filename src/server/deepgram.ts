// Speech-to-text via Deepgram's REST endpoint (no SDK, plain fetch).
//   POST https://api.deepgram.com/v1/listen  Authorization: Token <key>
// Either the raw audio bytes are the body, or JSON {"url": ...} pointing at a
// file Deepgram downloads itself (used for long recordings in Supabase Storage).

import { env } from "./env";

export class DeepgramError extends Error {}

const LISTEN_URL = "https://api.deepgram.com/v1/listen";

// First pass: general model with automatic language detection.
const PRIMARY = new URLSearchParams({
  model: "nova-2",
  smart_format: "true", // punctuation, capitalisation, numerals
  punctuate: "true",
  detect_language: "true",
});
// Retry when the first pass hears no words: multilingual model built for
// mixed speech (e.g. Hindi + English), which short clips often confuse.
const FALLBACK = new URLSearchParams({
  model: "nova-3",
  smart_format: "true",
  punctuate: "true",
  language: "multi",
});

export type TranscribeResult = {
  transcript: string;
  duration: number | null; // seconds of audio Deepgram decoded
};

async function listen(
  body: BodyInit,
  contentType: string,
  params: URLSearchParams
): Promise<TranscribeResult> {
  let res: Response;
  try {
    res = await fetch(`${LISTEN_URL}?${params}`, {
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
  const duration = typeof data?.metadata?.duration === "number" ? data.metadata.duration : null;
  // Diagnostics for empty transcripts (silence vs. language vs. format).
  console.warn(
    `Deepgram ok [${params.get("model")}]: chars=${transcript.length} confidence=${alt.confidence} ` +
      `duration=${duration}s language=${channel?.detected_language ?? params.get("language")}`
  );
  return { transcript, duration };
}

async function withFallback(body: BodyInit, contentType: string): Promise<TranscribeResult> {
  const first = await listen(body, contentType, PRIMARY);
  if (first.transcript) return first;
  const second = await listen(body, contentType, FALLBACK);
  return second.transcript ? second : first;
}

export function transcribeBytes(bytes: Uint8Array, contentType: string) {
  console.warn(
    `Transcribe: ${bytes.length} bytes, content-type=${contentType}, ` +
      `first-bytes=${Buffer.from(bytes.subarray(0, 12)).toString("hex")}`
  );
  return withFallback(bytes as unknown as BodyInit, contentType || "audio/webm");
}

export function transcribeUrl(url: string) {
  console.warn("Transcribe: by URL (Supabase Storage)");
  return withFallback(JSON.stringify({ url }), "application/json");
}

// ---------------------------------------------------------------------------
// Text-to-speech (Deepgram Aura): NoteFlow's spoken questions, e.g.
// "What is the subject, Sir?". Returns MP3 bytes.
// ---------------------------------------------------------------------------

const SPEAK_URL = "https://api.deepgram.com/v1/speak";

export async function synthesize(text: string): Promise<ArrayBuffer> {
  // "Luna": a warm, friendly, natural female voice, close to Google Assistant.
  // Change with DEEPGRAM_TTS_MODEL (e.g. aura-2-thalia-en, aura-2-asteria-en).
  const model = process.env.DEEPGRAM_TTS_MODEL?.trim() || "aura-2-luna-en";
  let res: Response;
  try {
    res = await fetch(`${SPEAK_URL}?model=${encodeURIComponent(model)}`, {
      method: "POST",
      headers: { Authorization: `Token ${env.deepgramKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    throw new DeepgramError(`Could not reach Deepgram: ${(err as Error).message}`);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const detail = body?.err_msg || body?.reason || body?.message || `HTTP ${res.status}`;
    throw new DeepgramError(`Deepgram speech error (${res.status}): ${detail}`);
  }
  return res.arrayBuffer();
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
