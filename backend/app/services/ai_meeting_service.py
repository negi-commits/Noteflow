"""Parse a spoken instruction into a structured meeting + reminder using Groq.

Example input:  "Remind me to call the client tomorrow at 3 pm, 15 minutes before."
Output: {title, start_time (ISO w/ offset), description, reminder_minutes:[int]}
"""

import json

from openai import OpenAI

from app.config import settings

SYSTEM_PROMPT = """You convert a short spoken instruction into ONE meeting/reminder.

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
No prose, no markdown, no extra keys."""


def parse_meeting(transcript: str, now_iso: str, timezone: str) -> dict:
    transcript = (transcript or "").strip()
    if not transcript:
        raise ValueError("Nothing was said.")
    if not settings.groq_key:
        raise ValueError("GROQ_API_KEY is missing from backend/.env")

    client = OpenAI(api_key=settings.groq_key, base_url=settings.groq_base_url)
    user = (
        f"Current datetime: {now_iso}\n"
        f"Timezone: {timezone}\n"
        f"Instruction: {transcript}"
    )
    resp = client.chat.completions.create(
        model=settings.groq_chat_model,
        temperature=0.1,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user},
        ],
    )
    raw = resp.choices[0].message.content or "{}"
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise ValueError("Could not understand that. Please try again.")

    title = str(data.get("title") or "").strip() or "Untitled reminder"
    start_time = str(data.get("start_time") or "").strip()
    if not start_time:
        raise ValueError("Couldn't work out a time from that. Try saying a date and time.")
    description = str(data.get("description") or "").strip()
    mins = data.get("reminder_minutes") or [15]
    reminder_minutes = []
    for m in mins:
        try:
            reminder_minutes.append(max(0, int(m)))
        except (TypeError, ValueError):
            continue
    if not reminder_minutes:
        reminder_minutes = [15]

    return {
        "title": title,
        "start_time": start_time,
        "description": description,
        "reminder_minutes": reminder_minutes,
        "transcript": transcript,
    }
