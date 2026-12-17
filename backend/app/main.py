from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.services import notification_service, reminder_service

from app.routes.transcription import router as transcription_router
from app.routes.notes import router as notes_router
from app.routes.meetings import router as meetings_router
from app.routes.reminders import router as reminders_router
from app.routes.drafts import router as drafts_router
from app.routes.push import router as push_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    init_db()
    notification_service.init_push()
    reminder_service.start()
    yield
    # Shutdown
    reminder_service.shutdown()


app = FastAPI(
    title="NoteFlow API",
    description="Backend for AI Notes — transcription, AI notes, meetings, reminders, push.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (
    transcription_router,
    notes_router,
    meetings_router,
    reminders_router,
    drafts_router,
    push_router,
):
    app.include_router(r, prefix="/api")


@app.get("/")
def home():
    return {"message": "NoteFlow API is running", "version": "2.0.0"}


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "push": notification_service.is_available(),
        "ai_model": settings.groq_chat_model,
        "groq_configured": bool(settings.groq_key),
    }
