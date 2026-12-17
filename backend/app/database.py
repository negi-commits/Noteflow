"""SQLAlchemy engine, session factory and declarative base.

Works with SQLite (default, local dev) or Postgres/Supabase. Just set
DATABASE_URL in backend/.env — any of these schemes is accepted and
normalised to the psycopg driver:
    sqlite:///./noteflow.db
    postgres://...            (Supabase sometimes gives this)
    postgresql://...
    postgresql+psycopg://...
"""

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from app.config import settings


def _normalise(url: str) -> str:
    if url.startswith("postgresql+"):
        return url
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    return url


DB_URL = _normalise(settings.database_url)

connect_args: dict = {}
if DB_URL.startswith("sqlite"):
    # SQLite needs this to be used across FastAPI's threads.
    connect_args = {"check_same_thread": False}
elif "psycopg" in DB_URL:
    # Supabase's transaction pooler (pgbouncer) doesn't support prepared
    # statements; disabling them keeps us compatible with every Supabase
    # connection mode (direct, session pooler, transaction pooler).
    connect_args = {"prepare_threshold": None}

engine = create_engine(
    DB_URL,
    connect_args=connect_args,
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

Base = declarative_base()


def get_db():
    """FastAPI dependency that yields a scoped session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create all tables. Called on startup."""
    from app import models  # noqa: F401  (register models)

    Base.metadata.create_all(bind=engine)
