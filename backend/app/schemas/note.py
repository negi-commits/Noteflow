from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

PointStatus = Literal["pending", "kept", "deleted"]
NoteSource = Literal["voice", "manual", "meeting"]


# --- AI generation -----------------------------------------------------------
class GenerateRequest(BaseModel):
    transcript: str = Field(min_length=1)
    subject: str | None = None


class GenerateResponse(BaseModel):
    subject: str | None = None
    points: list[str]
    model: str


# --- Points ------------------------------------------------------------------
class PointIn(BaseModel):
    content: str
    status: PointStatus = "kept"
    sort_order: int = 0


class PointOut(BaseModel):
    id: str
    content: str
    status: PointStatus
    sort_order: int

    class Config:
        from_attributes = True


class PointUpdate(BaseModel):
    content: str | None = None
    status: PointStatus | None = None


# --- Notes -------------------------------------------------------------------
class NoteCreate(BaseModel):
    title: str = "Untitled note"
    source: NoteSource = "manual"
    original_transcript: str = ""
    edited_transcript: str = ""
    summary: str = ""
    points: list[PointIn] = []


class NoteUpdate(BaseModel):
    title: str | None = None
    edited_transcript: str | None = None
    summary: str | None = None


class NoteOut(BaseModel):
    id: str
    title: str
    source: str
    original_transcript: str
    edited_transcript: str
    summary: str
    created_at: datetime
    updated_at: datetime
    points: list[PointOut] = []

    class Config:
        from_attributes = True
