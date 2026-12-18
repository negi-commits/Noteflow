// Groq (OpenAI-compatible chat completions), called with plain fetch.
// Powers: transcript -> note points, and spoken instruction -> meeting.

import { env } from "./env";

/** Raised for bad input the user can fix (mapped to HTTP 400 by callers). */
export class AiInputError extends Error {}

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

async function chatJson(system: string, user: string, temperature: number): Promise<string> {
  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.groqKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.groqModel(),
      temperature,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    throw new Error(`Groq ${res.status}: ${msg}`);
  }
  return body?.choices?.[0]?.message?.content ?? "";
}

// ---------------------------------------------------------------------------
// Transcript -> note points
// ---------------------------------------------------------------------------

const NOTES_PROMPT = `You are an expert meeting-notes assistant.
You convert raw meeting transcripts into concise, meaningful, organised points.

Rules:
- Remove filler and repetition; correct grammar WITHOUT changing meaning.
- Preserve important facts, figures, names, dates and technical terms.
- Do NOT invent decisions, action items or information not in the transcript.
- If the transcript is unclear, keep the uncertainty rather than fabricating.
- Separate unrelated topics into different points.
- Each point must be understandable on its own and reasonably short.
- Where the transcript clearly contains a decision, action item or deadline,
  prefix that point with "Decision:", "Action:" or "Deadline:" respectively.
- Support English, Hindi and Hinglish input; keep the speaker's language.

Return ONLY valid JSON of the exact shape:
{"points": ["first point", "second point", ...]}
No prose, no markdown, no extra keys.`;

/** Best-effort extraction of point strings from model output. */
function coercePoints(raw: string): string[] {
  const text = (raw ?? "").trim();
  try {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : data?.points;
    if (Array.isArray(list)) {
      const cleaned = list.map((p) => String(p).trim()).filter(Boolean);
      if (cleaned.length) return cleaned;
    }
  } catch {
    /* fall through to line parsing */
  }
  return text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-*•0-9.) ]+/, "").trim())
    .filter((l) => l && !l.startsWith("{") && !l.startsWith("}"));
}

export async function generatePoints(
  transcript: string,
  subject?: string | null
): Promise<{ points: string[]; model: string }> {
  const t = (transcript ?? "").trim();
  if (!t) throw new AiInputError("Transcript is empty.");
  const user = subject ? `Meeting subject: ${subject}\n\nTranscript:\n${t}` : t;
  const points = coercePoints(await chatJson(NOTES_PROMPT, user, 0.2));
  if (!points.length) throw new AiInputError("The AI returned no usable points. Please try again.");
  return { points, model: env.groqModel() };
}

// ---------------------------------------------------------------------------
// Spoken instruction -> meeting + reminder (voice "Speak" on Meetings)
// ---------------------------------------------------------------------------

const MEETING_PROMPT = `You convert a short spoken instruction into ONE meeting/reminder.

Return ONLY valid JSON of this exact shape:
{"title": string, "start_time": string, "description": string, "reminder_minutes": [int, ...]}

Rules:
- Resolve relative dates and times ("today", "tomorrow", "next Monday", "in 2 hours",
  "at 5pm", "this evening") against the provided CURRENT datetime and TIMEZONE.
- "start_time" MUST be a full ISO-8601 timestamp INCLUDING the timezone offset that
  matches the given timezone (e.g. 2026-12-18T15:00:00+05:30).
- If a time is given but no date, pick the next occurrence (today if still in the
  future, otherwise tomorrow). If no time is given, use 09:00 local.
- "reminder_minutes": minutes-before values the user asked for. "at meeting time" = 0.
  If the user didn't specify, use [15].
- "title": a concise summary of what the reminder is about.
- "description": any extra detail, otherwise "".
No prose, no markdown, no extra keys.`;

export async function parseMeeting(transcript: string, nowIso: string, timezone: string) {
  const t = (transcript ?? "").trim();
  if (!t) throw new AiInputError("Nothing was said.");

  const raw = await chatJson(
    MEETING_PROMPT,
    `Current datetime: ${nowIso}\nTimezone: ${timezone}\nInstruction: ${t}`,
    0.1
  );
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new AiInputError("Could not understand that. Please try again.");
  }

  const startTime = String(data.start_time ?? "").trim();
  if (!startTime) {
    throw new AiInputError("Couldn't work out a time from that. Try saying a date and time.");
  }
  const mins = Array.isArray(data.reminder_minutes) ? data.reminder_minutes : [15];
  const reminderMinutes = mins
    .map((m) => Math.trunc(Number(m)))
    .filter((m) => Number.isFinite(m))
    .map((m) => Math.max(0, m));

  return {
    title: String(data.title ?? "").trim() || "Untitled reminder",
    start_time: startTime,
    description: String(data.description ?? "").trim(),
    reminder_minutes: reminderMinutes.length ? reminderMinutes : [15],
    transcript: t,
  };
}
