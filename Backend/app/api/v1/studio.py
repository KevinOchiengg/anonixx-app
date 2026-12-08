"""Post Studio for admins: drafts kept on the server (finish on any device) and auto-captions."""
import base64
import json
import logging
from datetime import datetime, timezone
from typing import Optional

import httpx
from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.api.v1.drops import own_file
from app.config import settings
from app.database import get_database
from app.dependencies import require_scope

log = logging.getLogger(__name__)
router = APIRouter(prefix="/admin/studio", tags=["Admin"])

MAX_DRAFTS = 50
MAX_STATE_BYTES = 400_000
MAX_AUDIO_BYTES = 24 * 1024 * 1024
WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo"
LINE_CHARS = 32
LINE_SECONDS = 2.8


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _oid(did: str) -> ObjectId:
    try:
        return ObjectId(did)
    except Exception:
        raise HTTPException(404, "Draft not found.")


class DraftIn(BaseModel):
    title: str = Field("", max_length=120)
    format: str = Field("video", max_length=16)
    thumb: Optional[str] = Field(None, max_length=600)
    state: dict


def _summary(d: dict) -> dict:
    return {
        "id": str(d["_id"]),
        "title": d.get("title") or "",
        "format": d.get("format") or "video",
        "thumb": d.get("thumb"),
        "updated_at": d["updated_at"].isoformat() if d.get("updated_at") else None,
    }


def _checked(body: DraftIn) -> dict:
    if len(json.dumps(body.state)) > MAX_STATE_BYTES:
        raise HTTPException(413, "That draft is too big to save.")
    if body.thumb and not own_file(body.thumb):
        body.thumb = None
    return {"title": body.title.strip(), "format": body.format, "thumb": body.thumb, "state": body.state, "updated_at": _now()}


@router.get("/drafts")
async def list_drafts(admin_id: str = Depends(require_scope("content")), db=Depends(get_database)):
    rows = await db["studio_drafts"].find({"owner": admin_id}, {"state": 0}).sort("updated_at", -1).to_list(MAX_DRAFTS)
    return {"drafts": [_summary(d) for d in rows]}


@router.get("/drafts/{did}")
async def get_draft(did: str, admin_id: str = Depends(require_scope("content")), db=Depends(get_database)):
    d = await db["studio_drafts"].find_one({"_id": _oid(did), "owner": admin_id})
    if not d:
        raise HTTPException(404, "Draft not found.")
    return {**_summary(d), "state": d.get("state") or {}}


@router.post("/drafts")
async def create_draft(body: DraftIn, admin_id: str = Depends(require_scope("content")), db=Depends(get_database)):
    if await db["studio_drafts"].count_documents({"owner": admin_id}) >= MAX_DRAFTS:
        raise HTTPException(400, f"You have {MAX_DRAFTS} drafts. Post or delete some first.")
    doc = {"_id": ObjectId(), "owner": admin_id, "created_at": _now(), **_checked(body)}
    await db["studio_drafts"].insert_one(doc)
    return _summary(doc)


@router.put("/drafts/{did}")
async def save_draft(did: str, body: DraftIn, admin_id: str = Depends(require_scope("content")), db=Depends(get_database)):
    fields = _checked(body)
    r = await db["studio_drafts"].update_one({"_id": _oid(did), "owner": admin_id}, {"$set": fields})
    if not r.matched_count:
        raise HTTPException(404, "Draft not found.")
    return _summary({"_id": _oid(did), **fields})


@router.delete("/drafts/{did}")
async def delete_draft(did: str, admin_id: str = Depends(require_scope("content")), db=Depends(get_database)):
    await db["studio_drafts"].delete_one({"_id": _oid(did), "owner": admin_id})
    return {"ok": True}


def _lines(result: dict) -> list:
    """Whisper output as short timed caption lines."""
    words = [w for seg in result.get("segments") or [] for w in seg.get("words") or []]
    words = words or result.get("words") or []
    if not words:
        return [{"text": (seg.get("text") or "").strip(), "at": round(float(seg["start"]), 2), "until": round(float(seg["end"]), 2)}
                for seg in result.get("segments") or [] if (seg.get("text") or "").strip()]
    out, cur = [], None
    for w in words:
        word = (w.get("word") or "").strip()
        if not word:
            continue
        start, end = float(w.get("start") or 0), float(w.get("end") or 0)
        if cur and (len(cur["text"]) + 1 + len(word) > LINE_CHARS or end - cur["at"] > LINE_SECONDS
                    or cur["text"].endswith((".", "?", "!"))):
            out.append(cur)
            cur = None
        if cur:
            cur["text"] += f" {word}"
            cur["until"] = end
        else:
            cur = {"text": word, "at": start, "until": end}
    if cur:
        out.append(cur)
    return [{"text": c["text"], "at": round(c["at"], 2), "until": round(max(c["until"], c["at"] + 0.4), 2)} for c in out]


async def _whisper(audio: bytes, language: Optional[str]) -> dict:
    token = settings.CF_AI_TOKEN or settings.CF_STREAM_TOKEN
    if not (settings.CF_ACCOUNT_ID and token):
        raise HTTPException(503, "Auto-captions aren't set up yet.")
    body = {"audio": base64.b64encode(audio).decode(), "task": "transcribe", "vad_filter": True}
    if language:
        body["language"] = language[:5]
    url = f"https://api.cloudflare.com/client/v4/accounts/{settings.CF_ACCOUNT_ID}/ai/run/{WHISPER_MODEL}"
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            r = await client.post(url, json=body, headers={"Authorization": f"Bearer {token}"})
        data = r.json()
    except Exception as e:
        log.warning("captions failed: %s", e)
        raise HTTPException(502, "Couldn't reach the captions service. Try again.")
    if r.status_code != 200 or not data.get("success"):
        log.warning("captions refused: %s %s", r.status_code, str(data.get("errors"))[:300])
        raise HTTPException(502, "The captions service couldn't read that audio.")
    return data.get("result") or {}


@router.post("/captions")
async def auto_captions(
    file: Optional[UploadFile] = File(None),
    url: Optional[str] = Form(None),
    language: Optional[str] = Form(None),
    _: str = Depends(require_scope("content")),
):
    """Speech in a clip as timed caption lines. Send the audio itself, or the URL of an uploaded clip."""
    if file is not None:
        audio = await file.read(MAX_AUDIO_BYTES + 1)
    elif url and own_file(url):
        try:
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
                async with client.stream("GET", url) as r:
                    r.raise_for_status()
                    chunks, size = [], 0
                    async for c in r.aiter_bytes():
                        size += len(c)
                        if size > MAX_AUDIO_BYTES:
                            raise HTTPException(413, "That clip is too long to caption here. Caption it on the website.")
                        chunks.append(c)
            audio = b"".join(chunks)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(400, "Couldn't read that clip.")
    else:
        raise HTTPException(400, "Send the audio or an uploaded clip.")
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "That audio is too long to caption.")
    if not audio:
        raise HTTPException(400, "That audio is empty.")
    result = await _whisper(audio, language)
    return {"lines": _lines(result), "language": (result.get("transcription_info") or {}).get("language")}


async def ensure_indexes(db) -> None:
    await db["studio_drafts"].create_index([("owner", 1), ("updated_at", -1)], background=True)
