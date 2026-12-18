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

Also return:
- "title": a short title for this meeting (3-7 words), in the speaker's language.
- "meetings": every FUTURE meeting, call, review or follow-up that the transcript
  says should happen on a specific day or date. Resolve relative dates ("tomorrow",
  "next Monday", "on the 20th", "day after tomorrow") against the CURRENT datetime and
  TIMEZONE given. For each one:
    {"title": short name of that meeting,
     "start_time": full ISO-8601 timestamp WITH the timezone offset of TIMEZONE,
     "time_given": true if a time of day was said, false otherwise (then use 10:00)}
  Only future dates. Never invent meetings. If there are none, return [].

Return ONLY valid JSON of the exact shape:
{"title": "...", "points": ["first point", ...], "meetings": [ ... ]}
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

/**
 * The next 14 days with weekday names, in the user's time zone, e.g.
 * "Fri 2026-12-18 (today), Sat 2026-12-19 (tomorrow), Sun 2026-12-20, ...".
 * Language models are unreliable at weekday arithmetic ("next Monday");
 * giving them the calendar turns it into a lookup.
 */
function calendarFor(nowIso: string, timeZone: string): string {
  const start = new Date(nowIso);
  const fmt = (d: Date) => {
    try {
      const wd = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(d);
      const ymd = new Intl.DateTimeFormat("en-CA", { timeZone }).format(d); // YYYY-MM-DD
      return `${wd} ${ymd}`;
    } catch {
      return d.toISOString().slice(0, 10);
    }
  };
  return Array.from({ length: 14 }, (_, i) => {
    const label = fmt(new Date(start.getTime() + i * 86_400_000));
    return i === 0 ? `${label} (today)` : i === 1 ? `${label} (tomorrow)` : label;
  }).join(", ");
}

export type SuggestedMeeting = { title: string; start_time: string; time_given: boolean };

/** Keep only well-formed meetings that are actually in the future. */
function coerceMeetings(raw: unknown, now: Date): SuggestedMeeting[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SuggestedMeeting[] = [];
  for (const m of raw) {
    const title = String((m as { title?: unknown })?.title ?? "").trim();
    const start = String((m as { start_time?: unknown })?.start_time ?? "").trim();
    const when = new Date(start);
    if (!title || !start || Number.isNaN(when.getTime()) || when.getTime() <= now.getTime()) continue;
    const key = `${title.toLowerCase()}|${when.toISOString()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, start_time: start, time_given: Boolean((m as { time_given?: unknown }).time_given) });
  }
  return out.slice(0, 5);
}

export async function generatePoints(
  transcript: string,
  subject?: string | null,
  opts: { now?: string | null; timezone?: string | null } = {}
): Promise<{ points: string[]; model: string; title: string; meetings: SuggestedMeeting[] }> {
  const t = (transcript ?? "").trim();
  if (!t) throw new AiInputError("Transcript is empty.");
  const nowIso = opts.now || new Date().toISOString();
  const tz = opts.timezone || "UTC";
  const user =
    `Current datetime: ${nowIso}\nTimezone: ${tz}\n` +
    `Calendar (use it to resolve weekdays): ${calendarFor(nowIso, tz)}\n` +
    (subject ? `Meeting subject: ${subject}\n` : "") +
    `\nTranscript:\n${t}`;

  const raw = await chatJson(NOTES_PROMPT, user, 0.2);
  const points = coercePoints(raw);
  if (!points.length) throw new AiInputError("The AI returned no usable points. Please try again.");

  let title = "";
  let meetings: SuggestedMeeting[] = [];
  try {
    const data = JSON.parse(raw);
    title = String(data?.title ?? "").trim();
    meetings = coerceMeetings(data?.meetings, new Date(nowIso));
  } catch {
    /* points came from the line fallback; no title/meetings */
  }
  return { points, model: env.groqModel(), title, meetings };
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
    `Current datetime: ${nowIso}\nTimezone: ${timezone}\n` +
      `Calendar (use it to resolve weekdays): ${calendarFor(nowIso, timezone)}\n` +
      `Instruction: ${t}`,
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
