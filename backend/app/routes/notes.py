from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_device_id
from app.models import Note, NotePoint
from app.schemas.note import (
    GenerateRequest,
    GenerateResponse,
    NoteCreate,
    NoteUpdate,
    NoteOut,
    PointUpdate,
    PointIn,
)
from app.services.ai_notes_service import generate_points

router = APIRouter(prefix="/notes", tags=["Notes"])


@router.post("/generate", response_model=GenerateResponse)
def generate(body: GenerateRequest, _: str = Depends(get_device_id)):
    try:
        points, model = generate_points(body.transcript, body.subject)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI generation failed: {exc}")
    return GenerateResponse(subject=body.subject, points=points, model=model)


@router.post("", response_model=NoteOut, status_code=201)
def create_note(
    body: NoteCreate,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    note = Note(
        device_id=device_id,
        title=body.title or "Untitled note",
        source=body.source,
        original_transcript=body.original_transcript,
        edited_transcript=body.edited_transcript,
        summary=body.summary,
    )
    for i, p in enumerate(body.points):
        note.points.append(
            NotePoint(content=p.content, status=p.status, sort_order=p.sort_order or i)
        )
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.get("", response_model=list[NoteOut])
def list_notes(db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    return (
        db.query(Note)
        .filter(Note.device_id == device_id)
        .order_by(Note.updated_at.desc())
        .all()
    )


def _get_owned(db: Session, note_id: str, device_id: str) -> Note:
    note = db.get(Note, note_id)
    if note is None or note.device_id != device_id:
        raise HTTPException(status_code=404, detail="Note not found.")
    return note


@router.get("/{note_id}", response_model=NoteOut)
def get_note(note_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    return _get_owned(db, note_id, device_id)


@router.put("/{note_id}", response_model=NoteOut)
def update_note(
    note_id: str,
    body: NoteUpdate,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    note = _get_owned(db, note_id, device_id)
    if body.title is not None:
        note.title = body.title
    if body.edited_transcript is not None:
        note.edited_transcript = body.edited_transcript
    if body.summary is not None:
        note.summary = body.summary
    db.commit()
    db.refresh(note)
    return note


@router.delete("/{note_id}", status_code=204)
def delete_note(note_id: str, db: Session = Depends(get_db), device_id: str = Depends(get_device_id)):
    note = _get_owned(db, note_id, device_id)
    db.delete(note)
    db.commit()


@router.post("/{note_id}/points", response_model=NoteOut, status_code=201)
def add_point(
    note_id: str,
    body: PointIn,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    note = _get_owned(db, note_id, device_id)
    order = body.sort_order or (len(note.points))
    note.points.append(NotePoint(content=body.content, status=body.status, sort_order=order))
    db.commit()
    db.refresh(note)
    return note


@router.patch("/{note_id}/points/{point_id}", response_model=NoteOut)
def update_point(
    note_id: str,
    point_id: str,
    body: PointUpdate,
    db: Session = Depends(get_db),
    device_id: str = Depends(get_device_id),
):
    note = _get_owned(db, note_id, device_id)
    point = db.get(NotePoint, point_id)
    if point is None or point.note_id != note.id:
        raise HTTPException(status_code=404, detail="Point not found.")
    if body.content is not None:
        point.content = body.content
    if body.status is not None:
        point.status = body.status
    db.commit()
    db.refresh(note)
    return note
