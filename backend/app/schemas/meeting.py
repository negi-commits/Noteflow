from datetime import datetime
from typing import Literal

from pydantic import BaseModel

MeetingStatus = Literal["scheduled", "completed", "cancelled"]


class ReminderIn(BaseModel):
    # Minutes before start. 0 = at meeting time.
    minutes_before: int
    label: str | None = None


class ReminderOut(BaseModel):
    id: str
    reminder_time: str  # ISO UTC
    offset_label: str
    status: str
    sent_at: str | None = None


class MeetingCreate(BaseModel):
    title: str
    description: str = ""
    start_time: str          # ISO (may carry offset); stored as UTC
    end_time: str | None = None
    timezone: str = "UTC"
    location: str = ""
    meeting_link: str = ""
    reminders: list[ReminderIn] = []


class MeetingUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    timezone: str | None = None
    location: str | None = None
    meeting_link: str | None = None
    status: MeetingStatus | None = None
    reminders: list[ReminderIn] | None = None


class MeetingParseIn(BaseModel):
    transcript: str
    now: str          # client's current ISO datetime
    timezone: str = "UTC"


class MeetingParseOut(BaseModel):
    title: str
    start_time: str
    description: str
    reminder_minutes: list[int]
    transcript: str


class MeetingOut(BaseModel):
    id: str
    title: str
    description: str
    start_time: str
    end_time: str | None
    timezone: str
    location: str
    meeting_link: str
    status: str
    created_at: str
    reminders: list[ReminderOut] = []
