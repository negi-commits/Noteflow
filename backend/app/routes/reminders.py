from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_device_id
from app.models import Reminder, Meeting
from app.utils.datetime_utils import iso_z, utcnow

router = APIRouter(prefix="/reminders", tags=["Reminders"])


@router.get("")
def list_upcoming(db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    now = utcnow().replace(tzinfo=None)
    rows = (
        db.query(Reminder, Meeting)
        .join(Meeting, Reminder.meeting_id == Meeting.id)
        .filter(
            Reminder.device_id == device_id,
            Reminder.status == "pending",
            Meeting.status == "scheduled",
            Reminder.reminder_time >= now,
        )
        .order_by(Reminder.reminder_time.asc())
        .all()
    )
    return [
        {
            "id": r.id,
            "meetingId": m.id,
            "meetingTitle": m.title,
            "reminderTime": iso_z(r.reminder_time),
            "meetingStart": iso_z(m.start_time),
            "label": r.offset_label,
        }
        for r, m in rows
    ]


@router.delete("/{reminder_id}", status_code=204)
def cancel_reminder(reminder_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    r = db.get(Reminder, reminder_id)
    if r is None or r.device_id != device_id:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    r.status = "cancelled"
    db.commit()
