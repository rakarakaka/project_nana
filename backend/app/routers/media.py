"""
media.py — Media Generation Router for Project Nana.

Exposes endpoints for local image generation and cloud video fallback.
"""

import logging
from typing import Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.media_service import media_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/media", tags=["media"])


class ImageGenRequest(BaseModel):
    prompt: str = Field(..., min_length=1, description="Prompt for image generation")
    negative_prompt: str = ""
    width: int = 512
    height: int = 512
    steps: int = 4
    guidance_scale: float = 0.0
    model_id: str = "stabilityai/sdxl-turbo"


class VideoGenRequest(BaseModel):
    prompt: str = Field(..., min_length=1, description="Prompt for video generation")
    image_url: Optional[str] = None
    provider: str = "fal"
    api_key: Optional[str] = None


@router.post("/generate-image")
async def generate_image(req: ImageGenRequest):
    """Generate an image using diffusers with sequential VRAM management."""
    try:
        res = await media_service.generate_image(
            prompt=req.prompt,
            negative_prompt=req.negative_prompt,
            width=req.width,
            height=req.height,
            num_inference_steps=req.steps,
            guidance_scale=req.guidance_scale,
            model_id=req.model_id,
        )
        return res
    except Exception as e:
        logger.exception("Failed to generate image: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.post("/generate-video")
async def generate_video(req: VideoGenRequest):
    """Trigger external video generation API fallback."""
    try:
        res = await media_service.generate_video_api(
            prompt=req.prompt,
            image_url=req.image_url,
            provider=req.provider,
            api_key=req.api_key,
        )
        return res
    except Exception as e:
        logger.exception("Failed to generate video: %s", e)
        raise HTTPException(status_code=500, detail=str(e)) from e
