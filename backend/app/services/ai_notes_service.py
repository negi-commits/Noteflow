"""Turn a meeting transcript into concise, structured note points using Groq.

Returns a validated list of point strings. The model is instructed to never
invent decisions or action items and to preserve facts, names and figures.
"""

import json

from openai import OpenAI

from app.config import settings

SYSTEM_PROMPT = """You are an expert meeting-notes assistant.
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
No prose, no markdown, no extra keys."""


def _client() -> OpenAI:
    if not settings.groq_key:
        raise ValueError("GROQ_API_KEY is missing from backend/.env")
    return OpenAI(api_key=settings.groq_key, base_url=settings.groq_base_url)


def _coerce_points(raw: str) -> list[str]:
    """Best-effort extraction of a list of point strings from model output."""
    raw = (raw or "").strip()
    try:
        data = json.loads(raw)
        points = data.get("points", []) if isinstance(data, dict) else data
        cleaned = [str(p).strip() for p in points if str(p).strip()]
        if cleaned:
            return cleaned
    except (json.JSONDecodeError, AttributeError, TypeError):
        pass

    # Fallback: treat non-empty lines as points, stripping bullets/numbering.
    lines = []
    for line in raw.splitlines():
        text = line.strip().lstrip("-*•0123456789.) ").strip()
        if text and not text.startswith("{") and not text.startswith("}"):
            lines.append(text)
    return lines


def generate_points(transcript: str, subject: str | None = None) -> tuple[list[str], str]:
    """Generate structured note points. Returns (points, model_name)."""
    transcript = (transcript or "").strip()
    if not transcript:
        raise ValueError("Transcript is empty.")

    client = _client()
    model = settings.groq_chat_model

    user_content = transcript
    if subject:
        user_content = f"Meeting subject: {subject}\n\nTranscript:\n{transcript}"

    completion = client.chat.completions.create(
        model=model,
        temperature=0.2,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_content},
        ],
    )

    content = completion.choices[0].message.content or ""
    points = _coerce_points(content)
    if not points:
        raise ValueError("The AI returned no usable points. Please try again.")
    return points, model
