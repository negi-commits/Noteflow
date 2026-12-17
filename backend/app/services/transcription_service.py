"""Speech-to-text via Deepgram's REST endpoint (no SDK, raw HTTP).

We POST the raw audio bytes straight to Deepgram's pre-recorded endpoint:
    POST https://api.deepgram.com/v1/listen
    Authorization: Token <DEEPGRAM_API_KEY>
    Content-Type: <audio mime type>
    body: <audio bytes>
and read results.channels[0].alternatives[0].transcript from the JSON.
"""

import logging
import os
from pathlib import Path

import requests
from dotenv import load_dotenv

# Load backend/.env
BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

DEEPGRAM_URL = "https://api.deepgram.com/v1/listen"

log = logging.getLogger("noteflow.transcription")


class DeepgramError(RuntimeError):
    """Raised when Deepgram is unreachable or returns an error."""


def _api_key() -> str:
    key = os.getenv("DEEPGRAM_API_KEY") or os.getenv("Deepgram_API_KEY")
    if not key:
        raise ValueError("DEEPGRAM_API_KEY is missing from backend/.env")
    return key.strip()


def transcribe_audio(audio_bytes: bytes, filename: str, content_type: str) -> str:
    if not audio_bytes:
        raise ValueError("The uploaded recording is empty.")

    api_key = _api_key()
    params = {
        "model": "nova-2",         # Deepgram's general-purpose model
        "smart_format": "true",    # punctuation, capitalisation, numerals
        "punctuate": "true",
        "detect_language": "true",  # handle non-English speech automatically
    }
    headers = {
        "Authorization": f"Token {api_key}",
        "Content-Type": content_type or "audio/webm",
    }
    log.warning(
        "Transcribe: %d bytes, content-type=%s, first-bytes=%s",
        len(audio_bytes), content_type, audio_bytes[:12].hex(),
    )

    try:
        resp = requests.post(
            DEEPGRAM_URL,
            params=params,
            headers=headers,
            data=audio_bytes,
            timeout=120,
        )
    except requests.RequestException as exc:
        raise DeepgramError(f"Could not reach Deepgram: {exc}")

    if resp.status_code != 200:
        detail = resp.text
        try:
            body = resp.json()
            detail = body.get("err_msg") or body.get("reason") or body.get("message") or detail
        except Exception:
            pass
        raise DeepgramError(f"Deepgram error ({resp.status_code}): {detail}")

    data = resp.json()
    try:
        alt = data["results"]["channels"][0]["alternatives"][0]
        transcript = (alt.get("transcript") or "").strip()
        meta = data.get("metadata", {})
        detected = data["results"]["channels"][0].get("detected_language")
        log.warning(
            "Deepgram ok: chars=%d confidence=%s duration=%ss detected_language=%s",
            len(transcript), alt.get("confidence"), meta.get("duration"), detected,
        )
        return transcript
    except (KeyError, IndexError, TypeError):
        raise DeepgramError("Deepgram returned no transcript.")
