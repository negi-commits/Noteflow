from pydantic import BaseModel


class DraftIn(BaseModel):
    id: str | None = None
    subject: str = ""
    meeting_date: str = ""
    meeting_time: str = ""
    participants: str = ""
    category: str = ""
    description: str = ""
    workflow_stage: str = "subject"
    transcript: str = ""
    edited_transcript: str = ""
    points_json: str = "[]"
    recording_available: bool = False


class DraftOut(BaseModel):
    id: str
    subject: str
    meeting_date: str
    meeting_time: str
    participants: str
    category: str
    description: str
    workflow_stage: str
    transcript: str
    edited_transcript: str
    points_json: str
    recording_available: bool
    last_saved_at: str
