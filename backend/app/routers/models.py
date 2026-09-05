"""
models.py — Local GGUF model discovery, load/unload, and folder actions.
"""

import logging
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.config import STANDALONE_N_GPU_LAYERS, STANDALONE_N_THREADS
from app.services.llama_runtime import llama_runtime
from app.services.model_manager import model_manager
from app.services.settings_service import load_settings, save_settings, set_default_model_path, set_last_loaded_model
from app.utils.platform_folders import open_folder_in_explorer

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/models", tags=["models"])


class ImportRequest(BaseModel):
    file_path: str


class LoadModelRequest(BaseModel):
    """Relative path under models dir (posix) or absolute path under models root."""
    model_path: str = Field(..., description="e.g. qwen/model.gguf")


class DeleteModelRequest(BaseModel):
    model_path: Optional[str] = Field(None, description="Relative path or filename under models folder")
    model_id: Optional[str] = Field(None, description="Model ID alias")



class SetDefaultRequest(BaseModel):
    model_path: Optional[str] = Field(None, description="Relative path, or null to clear")


class PullModelRequest(BaseModel):
    model_id: str


def _resolve_load_path(model_path: str) -> Path:
    raw = (model_path or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="model_path is required")

    try:
        resolved = model_manager._safe_resolve_under_models(raw)
        return resolved
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("")
async def get_all_models():
    """All detected local GGUF models (uses last scan; refresh via /scan)."""
    try:
        items = model_manager.get_detected_models()
        settings = load_settings()
        return {
            "models": items,
            "modelsDirectory": model_manager.get_models_root_abs(),
            "settings": settings,
            "status": "ok" if llama_runtime.is_available else "offline",
        }
    except Exception as e:
        logger.exception("Failed to get models: %s", e)
        return {
            "models": [],
            "modelsDirectory": model_manager.get_models_root_abs(),
            "settings": {},
            "status": "offline",
            "error": str(e),
        }


@router.post("/scan")
async def rescan_models():
    """Rescan models folder recursively for local .gguf models."""
    try:
        found = model_manager.scan_models()
        settings = load_settings()
        return {
            "ok": True,
            "count": len(found),
            "models": model_manager.get_detected_models(),
            "settings": settings,
            "status": "ok" if llama_runtime.is_available else "offline",
        }
    except Exception as e:
        logger.exception("scan failed: %s", e)
        return {
            "ok": False,
            "count": 0,
            "models": [],
            "settings": {},
            "status": "offline",
            "error": str(e),
        }


@router.post("/recover")
async def recover_models():
    """Trigger model scan."""
    try:
        found = model_manager.scan_models()
        return {"ok": True, "count": len(found)}
    except Exception as e:
        logger.exception("recovery failed: %s", e)
        return {"ok": False, "count": 0, "error": str(e)}


@router.get("/sources")
async def get_model_sources():
    """Get list of downloadable models."""
    return model_manager.get_pull_sources()


@router.post("/pull")
async def pull_model(req: PullModelRequest):
    """Trigger background download of a model."""
    try:
        model_manager.pull_model(req.model_id)
        return {"ok": True, "status": "started"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("pull failed")
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.get("/pull/status")
async def get_pull_status():
    """Get status/progress of all active downloads."""
    return model_manager.downloads


@router.post("/pull/cancel")
async def cancel_pull_model(req: PullModelRequest):
    """Cancel an active background download of a model."""
    try:
        model_manager.cancel_pull(req.model_id)
        return {"ok": True, "status": "cancelled"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("cancel pull failed")
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.post("/load")
async def load_model(req: LoadModelRequest):
    """Load a GGUF into RAM via llama runtime with clean error handling."""
    try:
        path = _resolve_load_path(req.model_path)
        rel_for_entry = model_manager._to_relative_posix(path)
        entry = model_manager.get_entry_by_relative_path(rel_for_entry)
        if entry and entry.get("modelType") == "vision":
            return {
                "ok": False,
                "error": "MiniCPM-V is used automatically for image analysis and cannot be loaded as a chat model.",
            }
        ok, reason = model_manager.validate_model_file(path)
        if not ok:
            return {"ok": False, "error": f"Invalid model file: {reason}"}

        if not llama_runtime.is_available:
            return {
                "ok": False,
                "error": "Standalone runtime unavailable (llama-cpp-python is missing or failed to initialize).",
            }

        s = load_settings()
        n_ctx = s.get("contextSize", 4096)

        success = llama_runtime.load_model(
            model_path=str(path),
            n_ctx=n_ctx,
            n_threads=STANDALONE_N_THREADS,
            n_gpu_layers=0,  # Enforce CPU mode by default for universal compatibility
        )

        if not success:
            return {"ok": False, "error": f"Failed to initialize GGUF model '{path.name}' in CPU mode."}

        rel = model_manager._to_relative_posix(path)
        set_last_loaded_model(rel)
        if not s.get("defaultModelPath"):
            set_default_model_path(rel)

        return {"ok": True, "loadedPath": str(path), "relativePath": rel}

    except Exception as e:
        logger.error("Model load error for %s: %s", req.model_path, e)
        return {"ok": False, "error": f"Could not load model: {str(e)}"}



@router.post("/unload")
async def unload_model():
    try:
        llama_runtime.unload_model()
    except Exception as e:
        logger.exception("unload failed")
        raise HTTPException(status_code=500, detail=str(e)) from e
    return {"ok": True}


@router.get("/current")
async def get_current_model():
    try:
        root = ""
        try:
            root = model_manager.get_models_root_abs()
        except Exception:
            pass

        is_loaded = False
        model_path = None
        model_name = None
        is_avail = False

        if llama_runtime is not None:
            try:
                is_avail = bool(getattr(llama_runtime, "is_available", False))
                is_loaded = bool(getattr(llama_runtime, "is_loaded", False))
                model_path = getattr(llama_runtime, "_model_path", None)
                model_name = getattr(llama_runtime, "loaded_model_name", None)
            except Exception:
                pass

        if not is_loaded or not model_path:
            return {
                "model": None,
                "loaded": False,
                "modelPath": None,
                "relativePath": None,
                "modelName": None,
                "modelsDirectory": root,
                "runtime_available": is_avail,
            }

        abs_path = Path(model_path).resolve()
        abs_str = str(abs_path)
        rel: Optional[str] = None
        try:
            rel = model_manager._to_relative_posix(abs_path)
        except Exception:
            rel = None

        return {
            "model": rel or abs_str,
            "loaded": True,
            "modelPath": abs_str,
            "relativePath": rel,
            "modelName": model_name,
            "modelsDirectory": root,
            "runtime_available": is_avail,
        }
    except Exception as e:
        logger.exception("Failed to get current model: %s", e)
        return {
            "model": None,
            "loaded": False,
            "modelPath": None,
            "relativePath": None,
            "modelName": None,
            "modelsDirectory": "",
            "runtime_available": False,
            "error": str(e),
        }


@router.post("/import")
async def import_local_model(req: ImportRequest):
    try:
        new_model = model_manager.import_model(req.file_path)
        return {"status": "success", "model": new_model}
    except Exception as e:
        logger.error("Import failed: %s", e)
        return {"status": "error", "detail": str(e)}


@router.delete("/delete")
@router.post("/delete")
async def delete_model_endpoint(req: DeleteModelRequest):
    """Safely delete a local GGUF model file from disk."""
    target_path = req.model_path or req.model_id
    if not target_path:
        raise HTTPException(status_code=400, detail="model_path or model_id is required")

    try:
        success, message = model_manager.delete_model(target_path)
        if not success:
            return {"status": "error", "message": message, "ok": False}
        return {"status": "success", "message": message, "ok": True}
    except Exception as e:
        logger.exception("Error deleting model '%s': %s", target_path, e)
        return {"status": "error", "message": str(e), "ok": False}



@router.post("/open-folder")
async def open_models_folder():
    """Open the models directory in the OS file manager."""
    try:
        model_manager.ensure_directories()
        open_folder_in_explorer(model_manager.get_models_root_abs())
        return {"ok": True, "path": model_manager.get_models_root_abs()}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@router.post("/default")
async def set_default_model(req: SetDefaultRequest):
    try:
        if not req.model_path:
            set_default_model_path(None)
            return {"ok": True, "defaultModelPath": None}
        rel = req.model_path.replace("\\", "/").lstrip("/")
        if not model_manager.get_entry_by_relative_path(rel):
            model_manager.scan_models()
        entry = model_manager.get_entry_by_relative_path(rel)
        if not entry:
            return {"ok": False, "error": "Model not found after scan"}
        if entry.get("modelType") == "vision":
            return {"ok": False, "error": "MiniCPM-V is used automatically for image analysis."}
        set_default_model_path(rel)
        return {"ok": True, "defaultModelPath": rel}
    except Exception as e:
        return {"ok": False, "error": str(e)}


class SettingsUpdateRequest(BaseModel):
    defaultModelPath: Optional[str] = None
    lastLoadedModel: Optional[str] = None
    autoScanModels: Optional[bool] = None
    contextSize: Optional[int] = None
    maxNewTokens: Optional[int] = None
    chatHistoryLimit: Optional[int] = None
    personaEnabled: Optional[bool] = None
    memoryEnabled: Optional[bool] = None
    voiceProfile: Optional[str] = None
    voicePitch: Optional[float] = None
    voiceSpeed: Optional[float] = None
    voiceWarmth: Optional[str] = None
    userName: Optional[str] = None


@router.get("/settings")
async def get_settings():
    """Load settings."""
    try:
        return load_settings()
    except Exception as e:
        logger.exception("Failed to load settings: %s", e)
        return {}


@router.post("/settings")
async def update_settings(req: SettingsUpdateRequest):
    """Update settings."""
    try:
        s = load_settings()
        data = req.dict(exclude_unset=True)
        s.update(data)
        save_settings(s)
        return s
    except Exception as e:
        logger.exception("Failed to update settings: %s", e)
        return {"error": str(e)}
