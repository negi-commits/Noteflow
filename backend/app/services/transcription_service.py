
import os
from io import BytesIO
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI

# Load backend/.env
BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")


def transcribe_audio(audio_bytes: bytes, filename: str, content_type: str):
    api_key = (
        os.getenv("GROQ_API_KEY")
        or os.getenv("Groq_API_KEY")
        or os.getenv("OPENAI_API_KEY")
    )

    if not api_key:
        raise ValueError("Groq_API_KEY is missing from backend/.env")

    base_url = (
        "https://api.groq.com/openai/v1"
        if os.getenv("GROQ_API_KEY") or os.getenv("Groq_API_KEY")
        else None
    )
    client = OpenAI(api_key=api_key, base_url=base_url)

    result = client.audio.transcriptions.create(
        model="whisper-large-v3-turbo",
        file=(
            filename,
            BytesIO(audio_bytes),
            content_type
        ),
    )

    return result.text
