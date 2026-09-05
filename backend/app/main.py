"""
main.py — FastAPI application entry point for Project Nana.

Registers all routers, initializes services on startup,
and serves the frontend static files.
"""

import logging
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from app.config import DATA_DIR

API_TOKEN = secrets.token_hex(32)
TOKEN_FILE = DATA_DIR / ".api_token"
try:
    TOKEN_FILE.write_text(API_TOKEN, encoding="utf-8")
    if hasattr(os, "chmod"):
        try:
            os.chmod(TOKEN_FILE, 0o600)
        except Exception:
            pass
except Exception as _e:
    logging.getLogger("nana").warning("Failed to write token file: %s", _e)

# pyrefly: ignore [missing-import]
from fastapi import FastAPI
# pyrefly: ignore [missing-import]
from fastapi.middleware.cors import CORSMiddleware
# pyrefly: ignore [missing-import]
from fastapi.staticfiles import StaticFiles
# pyrefly: ignore [missing-import]
from fastapi.responses import FileResponse

from app.config import DATA_DIR
from app.routers import chat, screenshot, memory, models, media, speech
from app.services.llama_runtime import llama_runtime
from app.services.model_manager import model_manager
from app.services.memory_service import memory as memory_svc
from app.services.settings_service import load_settings

# ─── Logging ──────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s │ %(levelname)-7s │ %(name)s │ %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("nana")

ALLOWED_ORIGINS = {
    "http://127.0.0.1:8777",
    "http://localhost:8777",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
}


# ─── Lifespan (startup / shutdown) ────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize services on startup, clean up on shutdown."""
    logger.info("=" * 60)
    logger.info("  Project Nana v1.2 — Dedicated Reasoning, Memory & Media Agent")
    logger.info("=" * 60)

    try:
        await memory_svc.initialize()
        logger.info("✓ Database initialized")
    except Exception as e:
        logger.warning("Database init non-fatal warning: %s", e)

    try:
        model_manager.ensure_directories()
        model_manager.scan_models()
    except Exception as e:
        logger.warning("Initial model scan failed (non-fatal): %s", e)

    n_models = len(getattr(model_manager, "detected", []))
    if n_models:
        logger.info("✓ Found %d local GGUF model(s) under %s", n_models, model_manager.get_models_root())
    else:
        logger.info("  No .gguf models found yet — add files to %s", model_manager.get_models_root())

    if getattr(llama_runtime, "is_available", False):
        logger.info("✓ Local inference runtime ready (llama-cpp-python)")
    else:
        logger.warning("⚠ llama-cpp-python not installed — text inference unavailable")

    try:
        settings = load_settings()
        # Clear stale model paths from settings (files that no longer exist on disk)
        changed = False
        for key in ("defaultModelPath", "lastLoadedModel"):
            saved = settings.get(key)
            if not saved:
                continue
            try:
                p = model_manager._safe_resolve_under_models(
                    saved.replace("\\", "/").lstrip("/")
                )
                if not p.is_file():
                    logger.warning("Clearing stale settings.%s ('%s' not found on disk)", key, saved)
                    settings[key] = None
                    changed = True
            except Exception:
                logger.warning("Clearing invalid settings.%s ('%s')", key, saved)
                settings[key] = None
                changed = True
        if changed:
            from app.services.settings_service import save_settings
            save_settings(settings)
        if settings.get("autoScanModels", True) and n_models:
            chosen = model_manager.apply_auto_default_selection()
            if chosen:
                logger.info("  Default model selection: %s", chosen)
    except Exception as e:
        logger.warning("Auto model selection warning (non-fatal): %s", e)

    logger.info("─" * 60)
    logger.info("  Nana is ready at http://127.0.0.1:8777")
    logger.info("─" * 60)

    yield

    logger.info("Shutting down...")
    try:
        if getattr(llama_runtime, "is_loaded", False):
            llama_runtime.unload_model()
    except Exception as e:
        logger.warning("Shutdown unload error: %s", e)
    try:
        await memory_svc.close()
    except Exception as e:
        logger.warning("Shutdown memory close error: %s", e)


# ─── App ──────────────────────────────────────────────────────────────────────
app = FastAPI(
    title="Project Nana",
    description="Local AI Desktop Assistant",
    version="1.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(ALLOWED_ORIGINS),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def reject_untrusted_origins(request, call_next):
    """Block cross-site writes and validate the security token for Nana's local API."""
    # Exempt health & status endpoints from token verification
    exempt_paths = {"/api/status", "/health", "/", "/favicon.ico"}
    if request.url.path in exempt_paths:
        return await call_next(request)

    if request.url.path.startswith("/api/"):
        # 1. CORS / Origin Check for mutating methods
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            if not origin:
                from fastapi.responses import JSONResponse
                return JSONResponse({"detail": "Missing Origin header for mutating API request."}, status_code=403)
            
            parsed = urlparse(origin)
            normalized = f"{parsed.scheme}://{parsed.netloc}"
            if normalized not in ALLOWED_ORIGINS:
                from fastapi.responses import JSONResponse
                return JSONResponse({"detail": "Untrusted request origin."}, status_code=403)
        
        # 2. Token Authentication Check (accepts either X-Nana-Token or X-API-Token)
        if request.method != "OPTIONS":
            token_header = request.headers.get("x-nana-token") or request.headers.get("x-api-token")
            if not token_header or token_header != API_TOKEN:
                from fastapi.responses import JSONResponse
                return JSONResponse({"detail": "Unauthorized"}, status_code=401)
                
    return await call_next(request)


app.include_router(chat.router)
app.include_router(screenshot.router)
app.include_router(memory.router)
app.include_router(models.router)
app.include_router(media.router)
app.include_router(speech.router)


@app.get("/api/status")
async def get_status():
    """Health check — local runtime and models folder."""
    root = model_manager.get_models_root_abs()
    loaded_path = None
    if llama_runtime.is_loaded and llama_runtime._model_path:
        loaded_path = str(Path(llama_runtime._model_path).resolve())

    settings = load_settings()
    return {
        "version": "1.2.0",
        "backend": "ok",
        "models_directory": root,
        "model_count": len(model_manager.get_detected_models()),
        "standalone_available": llama_runtime.is_available,
        "standalone_loaded": llama_runtime.is_loaded,
        "standalone_model": llama_runtime.loaded_model_name,
        "model_loaded": llama_runtime.is_loaded,
        "loaded_model": llama_runtime.loaded_model_name,
        "loaded_model_path": loaded_path,
        "default_model_path": settings.get("defaultModelPath"),
    }



FRONTEND_DIR = Path(__file__).resolve().parent.parent.parent / "frontend"


@app.get("/")
async def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")


MEDIA_DIR = DATA_DIR / "generated_media"
MEDIA_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")
app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")
