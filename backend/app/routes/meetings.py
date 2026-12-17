from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_device_id
from app.models import Meeting, Reminder
from app.schemas.meeting import (
    MeetingCreate,
    MeetingUpdate,
    MeetingOut,
    ReminderOut,
    ReminderIn,
    MeetingParseIn,
    MeetingParseOut,
)
from app.utils.datetime_utils import parse_iso, iso_z, utcnow
from app.services.ai_meeting_service import parse_meeting

router = APIRouter(prefix="/meetings", tags=["Meetings"])


def _label_for(minutes: int) -> str:
    if minutes <= 0:
        return "At meeting time"
    if minutes % 1440 == 0:
        d = minutes // 1440
        return f"{d} day{'s' if d > 1 else ''} before"
    if minutes % 60 == 0:
        h = minutes // 60
        return f"{h} hour{'s' if h > 1 else ''} before"
    return f"{minutes} minutes before"


def _apply_reminders(meeting: Meeting, start_utc, reminders: list[ReminderIn], device_id: str):
    meeting.reminders.clear()
    for r in reminders:
        rt = start_utc - timedelta(minutes=max(0, r.minutes_before))
        meeting.reminders.append(
            Reminder(
                device_id=device_id,
                reminder_time=rt,
                offset_label=r.label or _label_for(r.minutes_before),
                status="pending",
            )
        )


def _serialize(m: Meeting) -> MeetingOut:
    return MeetingOut(
        id=m.id,
        title=m.title,
        description=m.description or "",
        start_time=iso_z(m.start_time),
        end_time=iso_z(m.end_time),
        timezone=m.timezone or "UTC",
        location=m.location or "",
        meeting_link=m.meeting_link or "",
        status=m.status,
        created_at=iso_z(m.created_at),
        reminders=[
            ReminderOut(
                id=r.id,
                reminder_time=iso_z(r.reminder_time),
                offset_label=r.offset_label or "",
                status=r.status,
                sent_at=iso_z(r.sent_at),
            )
            for r in m.reminders
        ],
    )


@router.post("", response_model=MeetingOut, status_code=201)
def create_meeting(
    body: MeetingCreate,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    try:
        start_utc = parse_iso(body.start_time)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid start_time.")
    end_utc = None
    if body.end_time:
        try:
            end_utc = parse_iso(body.end_time)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid end_time.")

    meeting = Meeting(
        device_id=device_id,
        title=body.title,
        description=body.description,
        start_time=start_utc.replace(tzinfo=None),
        end_time=end_utc.replace(tzinfo=None) if end_utc else None,
        timezone=body.timezone or "UTC",
        location=body.location,
        meeting_link=body.meeting_link,
        status="scheduled",
    )
    _apply_reminders(meeting, start_utc.replace(tzinfo=None), body.reminders, device_id)
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return _serialize(meeting)


@router.post("/parse", response_model=MeetingParseOut)
def parse_spoken_meeting(body: MeetingParseIn, _: str = Depends(get_device_id)):
    """Turn a spoken instruction into a structured meeting + reminder (no save)."""
    try:
        data = parse_meeting(body.transcript, body.now, body.timezone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Voice parsing failed: {exc}")
    return MeetingParseOut(**data)


@router.get("", response_model=list[MeetingOut])
def list_meetings(db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    rows = (
        db.query(Meeting)
        .filter(Meeting.device_id == device_id)
        .order_by(Meeting.start_time.asc())
        .all()
    )
    return [_serialize(m) for m in rows]


def _owned(db: Session, mid: str, device_id: str) -> Meeting:
    m = db.get(Meeting, mid)
    if m is None or m.device_id != device_id:
        raise HTTPException(status_code=404, detail="Meeting not found.")
    return m


@router.get("/{meeting_id}", response_model=MeetingOut)
def get_meeting(meeting_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    return _serialize(_owned(db, meeting_id, device_id))


@router.put("/{meeting_id}", response_model=MeetingOut)
def update_meeting(
    meeting_id: str,
    body: MeetingUpdate,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    m = _owned(db, meeting_id, device_id)
    if body.title is not None:
        m.title = body.title
    if body.description is not None:
        m.description = body.description
    if body.timezone is not None:
        m.timezone = body.timezone
    if body.location is not None:
        m.location = body.location
    if body.meeting_link is not None:
        m.meeting_link = body.meeting_link
    if body.status is not None:
        m.status = body.status
    if body.start_time is not None:
        try:
            m.start_time = parse_iso(body.start_time).replace(tzinfo=None)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid start_time.")
    if body.end_time is not None:
        m.end_time = parse_iso(body.end_time).replace(tzinfo=None) if body.end_time else None

    # Rebuild reminders whenever the client sends a reminder set. When the
    # start time changes the client is expected to resend reminders so their
    # fire times can be recomputed relative to the new start.
    if body.reminders is not None:
        _apply_reminders(m, m.start_time, body.reminders, device_id)

    db.commit()
    db.refresh(m)
    return _serialize(m)


@router.post("/{meeting_id}/complete", response_model=MeetingOut)
def complete_meeting(meeting_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    m = _owned(db, meeting_id, device_id)
    m.status = "completed"
    db.commit()
    db.refresh(m)
    return _serialize(m)


@router.delete("/{meeting_id}", status_code=204)
def delete_meeting(meeting_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    m = _owned(db, meeting_id, device_id)
    db.delete(m)
    db.commit()
