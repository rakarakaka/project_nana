"""
vram_manager.py — Sequential VRAM Orchestrator for Project Nana.

Prevents CUDA OOM on 8GB VRAM hardware (e.g. RTX 4050) by offloading/unloading
heavy models (llama_runtime GGUF, image diffusion, speech models) sequentially.
"""

import asyncio
import gc
import logging
from typing import Optional

logger = logging.getLogger(__name__)


class VRAMManager:
    def __init__(self):
        self._current_workload: Optional[str] = None
        self._lock = asyncio.Lock()

    @property
    def current_workload(self) -> Optional[str]:
        return self._current_workload

    def clear_gpu_cache(self):
        """Invoke garbage collection and free PyTorch CUDA cache if available."""
        gc.collect()
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
                torch.cuda.ipc_collect()
                logger.debug("✓ PyTorch CUDA cache cleared.")
        except ImportError:
            pass
        except Exception as e:
            logger.warning("Failed to clear CUDA cache: %s", e)

    async def prepare_for_workload(self, workload_type: str) -> None:
        """
        Sequentially manage GPU VRAM allocation before launching heavy operations.
        Workload types: 'llm', 'image_gen', 'speech'.
        """
        async with self._lock:
            if self._current_workload == workload_type:
                return

            logger.info("VRAMManager: Switching workload from '%s' to '%s'", self._current_workload, workload_type)

            if workload_type == "image_gen":
                # Unload LLM from GPU to system RAM to prevent CUDA OOM during diffusion
                from app.services.llama_runtime import llama_runtime
                if llama_runtime.is_loaded:
                    logger.info("VRAMManager: Unloading LLM to system RAM for image generation.")
                    await asyncio.to_thread(llama_runtime.unload_model)
                
                self.clear_gpu_cache()

            elif workload_type == "llm":
                # Ensure GPU cache is clean before LLM inference
                self.clear_gpu_cache()

            elif workload_type == "speech":
                # Speech models (Whisper/TTS) run on CPU or minimal VRAM
                pass

            self._current_workload = workload_type


vram_manager = VRAMManager()
