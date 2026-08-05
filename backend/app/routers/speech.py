"""
speech.py — Real-Time Speech Router for Project Nana.

Exposes endpoints for Speech-To-Text (Whisper) and Text-To-Speech (TTS).
"""

import base64
import logging
from typing import Optional
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from app.services.speech_service import speech_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/speech", tags=["speech"])


class TranscribeRequest(BaseModel):
    audio_base64: str = Field(..., description="Base64 encoded WAV/WebM audio bytes")
    model_size: str = "tiny.en"


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Text to convert into speech")
    voice: str = "nana_warm"
    speed: float = 1.0
    pitch: float = 1.0


@router.post("/transcribe")
async def transcribe_audio(req: TranscribeRequest):
    """Transcribe microphone audio bytes using Faster-Whisper."""
    try:
        raw_b64 = req.audio_base64
        if "," in raw_b64:
            raw_b64 = raw_b64.split(",", 1)[1]
        audio_bytes = base64.b64decode(raw_b64)

        res = await speech_service.transcribe_audio(audio_bytes, model_size=req.model_size)
        return res
    except Exception as e:
        logger.exception("Transcription failed: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.post("/synthesize")
async def synthesize_speech(req: SynthesizeRequest):
    """Synthesize text into WAV speech audio."""
    try:
        wav_bytes = await speech_service.synthesize_speech(
            text=req.text,
            voice=req.voice,
            speed=req.speed,
            pitch=req.pitch,
        )
        return Response(content=wav_bytes, media_type="audio/wav")
    except Exception as e:
        logger.exception("Speech synthesis failed: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from e
