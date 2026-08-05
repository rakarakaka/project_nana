"""
media_service.py — Media Generation Pipeline (Image + Video Fallback) for Project Nana.

- Image Generation: Uses `diffusers` (SDXL-Turbo / SD1.5 / FLUX.1-schnell lightweight) with VRAM CPU offloading.
- Video Generation Fallback: External API integration (Runware / Fal.ai / generic HTTP endpoint).
"""

import os
import time
import uuid
import logging
import asyncio
from pathlib import Path
from typing import Dict, Any, Optional
from PIL import Image

from app.config import DATA_DIR
from app.services.vram_manager import vram_manager

logger = logging.getLogger(__name__)

MEDIA_DIR = DATA_DIR / "generated_media"
MEDIA_DIR.mkdir(parents=True, exist_ok=True)


class MediaService:
    def __init__(self):
        self._image_pipe = None
        self._loaded_model_id: Optional[str] = None

    def _get_api_key(self, key_name: str) -> Optional[str]:
        """Fetch API key from environment variable."""
        return os.getenv(key_name) or os.getenv(key_name.upper())

    async def generate_image(
        self,
        prompt: str,
        negative_prompt: str = "",
        width: int = 512,
        height: int = 512,
        num_inference_steps: int = 4,
        guidance_scale: float = 0.0,
        model_id: str = "stabilityai/sdxl-turbo",
    ) -> Dict[str, Any]:
        """
        Generate an image locally using diffusers with VRAM CPU offloading.
        """
        # Prepare VRAM (unload LLM if loaded)
        await vram_manager.prepare_for_workload("image_gen")

        def _run_diffusers():
            try:
                import torch
                from diffusers import AutoPipelineForText2Image

                device = "cuda" if torch.cuda.is_available() else "cpu"
                torch_dtype = torch.float16 if device == "cuda" else torch.float32

                logger.info("Initializing image pipeline: %s (device=%s)", model_id, device)

                if self._image_pipe is None or self._loaded_model_id != model_id:
                    # Clean previous pipeline
                    if self._image_pipe is not None:
                        del self._image_pipe
                        self._image_pipe = None
                        vram_manager.clear_gpu_cache()

                    self._image_pipe = AutoPipelineForText2Image.from_pretrained(
                        model_id,
                        torch_dtype=torch_dtype,
                        variant="fp16" if torch_dtype == torch.float16 else None,
                    )

                    if device == "cuda":
                        try:
                            self._image_pipe.enable_model_cpu_offload()
                        except Exception:
                            self._image_pipe.to("cuda")
                    else:
                        self._image_pipe.to("cpu")

                    self._loaded_model_id = model_id

                generator = torch.Generator(device=device).manual_seed(int(time.time() * 1000) % 2**32)

                # Generate image
                kwargs = {
                    "prompt": prompt,
                    "num_inference_steps": num_inference_steps,
                    "width": width,
                    "height": height,
                    "generator": generator,
                }
                if guidance_scale > 0:
                    kwargs["guidance_scale"] = guidance_scale
                if negative_prompt and "sdxl-turbo" not in model_id.lower():
                    kwargs["negative_prompt"] = negative_prompt

                output = self._image_pipe(**kwargs)
                img: Image.Image = output.images[0]

                filename = f"nana_img_{uuid.uuid4().hex[:10]}.png"
                out_path = MEDIA_DIR / filename
                img.save(out_path, format="PNG")

                logger.info("✓ Generated image saved to %s", out_path)
                return {
                    "status": "success",
                    "file_path": str(out_path.resolve()),
                    "filename": filename,
                    "media_type": "image",
                    "width": img.width,
                    "height": img.height,
                    "prompt": prompt,
                }
            except ImportError as ie:
                logger.warning("Diffusers or PyTorch not available for local generation: %s", ie)
                # Pillow placeholder fallback if diffusers/torch not installed yet
                return self._generate_fallback_image(prompt, width, height)
            except Exception as e:
                logger.error("Image generation failed: %s", e)
                raise RuntimeError(f"Image generation failed: {e}")

        return await asyncio.to_thread(_run_diffusers)

    def _generate_fallback_image(self, prompt: str, width: int, height: int) -> Dict[str, Any]:
        """Fallback helper when diffusers package is installing or missing."""
        from PIL import ImageDraw, ImageFont
        img = Image.new("RGB", (width, height), color=(30, 25, 45))
        draw = ImageDraw.Draw(img)
        draw.rectangle([10, 10, width - 10, height - 10], outline=(180, 140, 230), width=3)
        draw.text((20, height // 2 - 20), f"Nana Media Canvas\n{prompt[:40]}...", fill=(240, 230, 255))
        
        filename = f"nana_concept_{uuid.uuid4().hex[:10]}.png"
        out_path = MEDIA_DIR / filename
        img.save(out_path, format="PNG")
        return {
            "status": "success",
            "file_path": str(out_path.resolve()),
            "filename": filename,
            "media_type": "image",
            "width": width,
            "height": height,
            "prompt": prompt,
            "note": "Install diffusers and torch for full neural render.",
        }

    async def generate_video_api(
        self,
        prompt: str,
        image_url: Optional[str] = None,
        provider: str = "fal",
        api_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        External video generation fallback (Runware / Fal.ai / Generic HTTP API).
        Prevents CUDA OOM on local 8GB VRAM GPUs.
        """
        resolved_key = api_key or self._get_api_key(f"{provider}_api_key") or os.getenv("MEDIA_API_KEY")
        if not resolved_key:
            raise ValueError(
                f"Video generation requires an API key for {provider}. "
                f"Set {provider.upper()}_API_KEY in environment or settings."
            )

        logger.info("Triggering video generation API (%s) for prompt: %s", provider, prompt[:50])

        import urllib.request
        import json

        def _call_api():
            if provider.lower() == "fal":
                url = "https://fal.run/fal-ai/fast-svd"
                headers = {
                    "Authorization": f"Key {resolved_key}",
                    "Content-Type": "application/json",
                }
                payload = {"prompt": prompt}
                if image_url:
                    payload["image_url"] = image_url

                req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers)
                with urllib.request.urlopen(req) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    video_url = data.get("video", {}).get("url") or data.get("video_url")
                    return video_url
            else:
                raise ValueError(f"Unsupported video generation provider: {provider}")

        try:
            v_url = await asyncio.to_thread(_call_api)
            return {
                "status": "success",
                "video_url": v_url,
                "provider": provider,
                "prompt": prompt,
                "media_type": "video",
            }
        except Exception as e:
            logger.error("External video generation API call failed: %s", e)
            raise RuntimeError(f"Video generation API failed: {e}")


media_service = MediaService()
