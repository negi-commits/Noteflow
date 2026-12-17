
from fastapi import APIRouter, UploadFile, File, HTTPException
from openai import OpenAI, APIError

from app.services.transcription_service import transcribe_audio

router = APIRouter()

# Maximum upload size: 25 MB
MAX_FILE_SIZE = 25 * 1024 * 1024

# Supported audio formats
ALLOWED_TYPES = {
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
    "audio/mp3",
    "audio/mpga",
    "audio/m4a",
    "audio/wav",
    "audio/x-wav",
    "audio/flac",
}


@router.post("/transcribe")
async def transcribe(file: UploadFile = File(...)):

    # Normalize MIME type, removing parameters such as codecs=opus
    audio_type = (file.content_type or "").split(";")[0].lower()

    if audio_type not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format: {audio_type}"
        )

    try:
        audio_bytes = await file.read()

        if not audio_bytes:
            raise HTTPException(
                status_code=400,
                detail="The uploaded recording is empty."
            )

        if len(audio_bytes) > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=413,
                detail="Audio file exceeds the 25 MB limit."
            )

        transcript = transcribe_audio(
            audio_bytes=audio_bytes,
            filename=file.filename or "recording.webm",
            content_type=audio_type,
        )

        return {
            "success": True,
            "message": "Transcription completed successfully.",
            "transcript": transcript,
        }

    except HTTPException:
        raise

    except ValueError as error:
        raise HTTPException(
            status_code=500,
            detail=str(error)
        )

    except APIError as error:
        raise HTTPException(
            status_code=502,
            detail=str(error)
        )

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred during transcription."
        )

    finally:
        await file.close()
