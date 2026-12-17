"""Database models for NoteFlow.

Identity model (no auth yet): every row is scoped by `device_id`, a random
id the client generates once and stores locally, then sends on every request
via the `X-Device-Id` header. This isolates one device's notes, meetings and
push subscriptions from another's. It is NOT secure cross-device sync — any
client that presents a device id sees that device's data — but it is the
correct, honest boundary for a single-device prototype and leaves room to
swap in real authentication later without reshaping the tables.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Column,
    String,
    Text,
    Integer,
    DateTime,
    ForeignKey,
    Index,
)
from sqlalchemy.orm import relationship

from app.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Note(Base):
    __tablename__ = "notes"

    id = Column(String, primary_key=True, default=_uuid)
    device_id = Column(String, index=True, nullable=False)
    title = Column(String, nullable=False, default="Untitled note")
    # voice | manual | meeting
    source = Column(String, nullable=False, default="manual")
    original_transcript = Column(Text, default="")
    edited_transcript = Column(Text, default="")
    summary = Column(Text, default="")
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    points = relationship(
        "NotePoint",
        back_populates="note",
        cascade="all, delete-orphan",
        order_by="NotePoint.sort_order",
    )


class NotePoint(Base):
    __tablename__ = "note_points"

    id = Column(String, primary_key=True, default=_uuid)
    note_id = Column(String, ForeignKey("notes.id", ondelete="CASCADE"), index=True)
    content = Column(Text, nullable=False)
    # pending | kept | deleted
    status = Column(String, nullable=False, default="pending")
    sort_order = Column(Integer, default=0)
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    note = relationship("Note", back_populates="points")


class Draft(Base):
    __tablename__ = "drafts"

    id = Column(String, primary_key=True, default=_uuid)
    device_id = Column(String, index=True, nullable=False)
    subject = Column(String, default="")
    meeting_date = Column(String, default="")   # ISO date (local)
    meeting_time = Column(String, default="")    # HH:MM (local)
    participants = Column(Text, default="")
    category = Column(String, default="")
    description = Column(Text, default="")
    # subject | recording | transcript | review | done
    workflow_stage = Column(String, default="subject")
    transcript = Column(Text, default="")
    edited_transcript = Column(Text, default="")
    points_json = Column(Text, default="[]")
    recording_available = Column(Integer, default=0)
    last_saved_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)
    created_at = Column(DateTime, default=_utcnow)


class Meeting(Base):
    __tablename__ = "meetings"

    id = Column(String, primary_key=True, default=_uuid)
    device_id = Column(String, index=True, nullable=False)
    title = Column(String, nullable=False)
    description = Column(Text, default="")
    start_time = Column(DateTime, nullable=False)  # stored in UTC
    end_time = Column(DateTime, nullable=True)     # stored in UTC
    timezone = Column(String, default="UTC")       # IANA tz of the creator
    location = Column(String, default="")
    meeting_link = Column(String, default="")
    # scheduled | completed | cancelled
    status = Column(String, nullable=False, default="scheduled")
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)

    reminders = relationship(
        "Reminder",
        back_populates="meeting",
        cascade="all, delete-orphan",
        order_by="Reminder.reminder_time",
    )


class Reminder(Base):
    __tablename__ = "reminders"

    id = Column(String, primary_key=True, default=_uuid)
    meeting_id = Column(String, ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    device_id = Column(String, index=True, nullable=False)
    reminder_time = Column(DateTime, nullable=False)  # stored in UTC
    offset_label = Column(String, default="")         # e.g. "15 minutes before"
    # pending | sent | failed | cancelled
    status = Column(String, nullable=False, default="pending")
    sent_at = Column(DateTime, nullable=True)

    meeting = relationship("Meeting", back_populates="reminders")


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id = Column(String, primary_key=True, default=_uuid)
    device_id = Column(String, index=True, nullable=False)
    endpoint = Column(String, unique=True, nullable=False)
    subscription_json = Column(Text, nullable=False)
    created_at = Column(DateTime, default=_utcnow)


Index("ix_notes_device_updated", Note.device_id, Note.updated_at)
Index("ix_meetings_device_start", Meeting.device_id, Meeting.start_time)
Index("ix_reminders_status_time", Reminder.status, Reminder.reminder_time)
