"""
memory.py — Conversation history API router.
CRUD operations for conversations and messages.
"""

import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from app.config import DATA_DIR
from app.services.memory_service import memory

router = APIRouter(prefix="/api", tags=["memory"])


@router.get("/conversations")
async def list_conversations():
    """List all conversations, newest first."""
    conversations = await memory.list_conversations()
    return {"conversations": conversations}


@router.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: str):
    """Get all messages in a specific conversation."""
    messages = await memory.get_conversation_messages(conversation_id)
    if not messages:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"conversation_id": conversation_id, "messages": messages}


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    """Delete a conversation and all its messages."""
    await memory.delete_conversation(conversation_id)
    return {"status": "deleted", "conversation_id": conversation_id}


@router.get("/memory/user")
async def get_user_memory():
    """Retrieve user memory profile (facts + semantic memories)."""
    from app.services.user_memory_service import user_memory
    from app.services.lance_service import lance_service
    import logging
    logger = logging.getLogger("nana")
    
    facts = await user_memory.get_memory_async()
    semantic_list = []
    try:
        if lance_service._table is not None:
            res = lance_service._table.search().limit(100).to_list()
            for r in res:
                r.pop("vector", None)
                semantic_list.append(r)
    except Exception as e:
        logger.error("Failed to read semantic list: %s", e)
        
    return {
        "facts": facts,
        "semantic": semantic_list
    }


@router.post("/memory/user")
async def update_user_memory(data: dict):
    """Update the lightweight user memory profile."""
    from app.services.user_memory_service import user_memory
    facts = await user_memory.update_memory_async(data)
    return {"facts": facts}


@router.post("/memory/clear")
async def clear_all_memories():
    """Clear all memories from SQLite and LanceDB."""
    from app.services.user_memory_service import user_memory
    from app.services.lance_service import lance_service
    await user_memory.clear_memory_async()
    await lance_service.clear_all()
    return {"ok": True}
