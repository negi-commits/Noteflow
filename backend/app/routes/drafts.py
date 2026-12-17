from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_device_id
from app.models import Draft
from app.schemas.draft import DraftIn, DraftOut
from app.utils.datetime_utils import iso_z

router = APIRouter(prefix="/drafts", tags=["Drafts"])


def _serialize(d: Draft) -> DraftOut:
    return DraftOut(
        id=d.id,
        subject=d.subject or "",
        meeting_date=d.meeting_date or "",
        meeting_time=d.meeting_time or "",
        participants=d.participants or "",
        category=d.category or "",
        description=d.description or "",
        workflow_stage=d.workflow_stage or "subject",
        transcript=d.transcript or "",
        edited_transcript=d.edited_transcript or "",
        points_json=d.points_json or "[]",
        recording_available=bool(d.recording_available),
        last_saved_at=iso_z(d.last_saved_at),
    )


@router.post("", response_model=DraftOut)
def upsert_draft(
    body: DraftIn,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    """Create or update a draft (idempotent on id)."""
    draft = None
    if body.id:
        draft = db.get(Draft, body.id)
        if draft is not None and draft.device_id != device_id:
            raise HTTPException(status_code=404, detail="Draft not found.")
    if draft is None:
        draft = Draft(device_id=device_id)
        if body.id:
            draft.id = body.id
        db.add(draft)

    draft.subject = body.subject
    draft.meeting_date = body.meeting_date
    draft.meeting_time = body.meeting_time
    draft.participants = body.participants
    draft.category = body.category
    draft.description = body.description
    draft.workflow_stage = body.workflow_stage
    draft.transcript = body.transcript
    draft.edited_transcript = body.edited_transcript
    draft.points_json = body.points_json
    draft.recording_available = 1 if body.recording_available else 0
    db.commit()
    db.refresh(draft)
    return _serialize(draft)


@router.get("", response_model=list[DraftOut])
def list_drafts(db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    rows = (
        db.query(Draft)
        .filter(Draft.device_id == device_id)
        .order_by(Draft.last_saved_at.desc())
        .all()
    )
    return [_serialize(d) for d in rows]


@router.delete("/{draft_id}", status_code=204)
def delete_draft(draft_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    d = db.get(Draft, draft_id)
    if d is None or d.device_id != device_id:
        raise HTTPException(status_code=404, detail="Draft not found.")
    db.delete(d)
    db.commit()
