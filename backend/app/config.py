"""Application configuration, loaded from backend/.env."""

from pathlib import Path
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    # --- AI / Groq ---------------------------------------------------------
    # Accepts GROQ_API_KEY or Groq_API_KEY (env names are case-insensitive).
    groq_api_key: str | None = None
    openai_api_key: str | None = None
    # Groq chat model used to turn transcripts into structured note points.
    groq_chat_model: str = "openai/gpt-oss-120b"
    # Groq speech-to-text model.
    groq_transcribe_model: str = "whisper-large-v3-turbo"

    # --- Database ----------------------------------------------------------
    # Default: local SQLite file in the backend folder. Point this at a
    # Supabase / Postgres URL (postgresql+psycopg://...) to go persistent.
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'noteflow.db').as_posix()}"

    # --- CORS --------------------------------------------------------------
    cors_origins: str = "http://localhost:3000,http://localhost:3001"

    # --- Web Push (VAPID) --------------------------------------------------
    vapid_subject: str = "mailto:admin@noteflow.local"
    # Optional: the VAPID private key (PEM text, or base64 of the PEM file).
    # Set this on hosts with an ephemeral disk (Render, Railway, Fly) so the
    # key survives redeploys; otherwise one is generated into vapid_private.pem.
    vapid_private_key: str | None = None

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @property
    def groq_key(self) -> str | None:
        return self.groq_api_key or self.openai_api_key

    @property
    def groq_base_url(self) -> str | None:
        # When a Groq key is present, talk to Groq's OpenAI-compatible API.
        return "https://api.groq.com/openai/v1" if self.groq_api_key else None

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
