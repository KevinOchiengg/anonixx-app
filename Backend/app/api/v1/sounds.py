"""Sounds library. Admins upload tracks (R2) and tag each with moods and an energy; drops get the
track that fits their words (utils/sound_match.py). `mood` stays "any" in the payload for older apps."""
import asyncio
import logging
from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.database import get_database
from app.utils import r2_storage, sound_match

from app.dependencies import get_current_user_id, require_scope
from app.utils.audit import audit
router = APIRouter(prefix="/sounds", tags=["sounds"])
log = logging.getLogger(__name__)
MATCH_OPTIONS = 3
REMATCH_PAUSE_S = 0.2

MAX_BYTES = 5 * 1024 * 1024
ALLOWED_TYPES = {"audio/mpeg", "audio/mp3", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac"}


def _out(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "title": doc.get("title", ""),
        "mood": "any",
        "moods": doc.get("moods") or [],
        "energy": doc.get("energy") or "medium",
        "url": doc.get("url", ""),
        "active": bool(doc.get("active", True)),
        "created_at": doc["created_at"].isoformat() if doc.get("created_at") else None,
    }


def _oid(sound_id: str) -> ObjectId:
    try:
        return ObjectId(sound_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Sound not found.")


@router.get("")
async def list_active_sounds(db=Depends(get_database)):
    docs = await db["sounds"].find({"active": True}).sort("created_at", 1).to_list(500)
    return {"sounds": [{k: v for k, v in _out(d).items() if k != "active"} for d in docs]}


@router.get("/moods")
async def sound_moods():
    return {"moods": list(sound_match.MOODS), "energies": list(sound_match.ENERGIES)}


class MatchBody(BaseModel):
    text: str = Field("", max_length=3000)
    kind: Optional[str] = None


@router.post("/match")
async def match_sounds(body: MatchBody, _: str = Depends(get_current_user_id), db=Depends(get_database)):
    """The tracks that fit a drop being written, best first: the pick, then the alternatives."""
    mood = await sound_match.read_mood(db, body.text, body.kind if body.kind in ("hookup", "confession") else None)
    ranked = await sound_match.rank(db, mood)
    return {"sounds": [{k: v for k, v in _out(d).items() if k != "active"} for d in ranked[:MATCH_OPTIONS]]}


def _rematch_query() -> dict:
    """Text confessions and hookups whose track nobody picked by hand."""
    return {
        "kind": {"$in": ["confession", "hookup"]},
        "media_url": None, "poll": None, "sound_off": {"$ne": True},
        "$or": [{"sound": None}, {"sound.auto": True},
                {"is_admin_drop": {"$ne": True}, "sound.auto": {"$exists": False}}],
    }


async def _rematch(db) -> None:
    from app.api.v1.drops import sound_text
    sounds = await db["sounds"].find({"active": True}).to_list(500)
    if not sounds:
        return
    done = 0
    picks: dict = {}
    async for d in db["drops"].find(_rematch_query(), {"confession": 1, "hookup": 1, "kind": 1}):
        try:
            mood = await sound_match.read_mood(db, sound_text(d.get("confession"), d.get("hookup")), d.get("kind"))
            fair = max(1.0, done / len(sounds))
            ranked = await sound_match.rank(db, mood, sounds, used={k: round(3 * n / fair) for k, n in picks.items()})
            if ranked:
                picks[str(ranked[0]["_id"])] = picks.get(str(ranked[0]["_id"]), 0) + 1
            change = {"$set": {"sound": sound_match.as_drop_sound(ranked[0], auto=True)}} if ranked else {"$unset": {"sound": ""}}
            await db["drops"].update_one({"_id": d["_id"]}, change)
            done += 1
        except Exception as e:
            log.warning("sound rematch skipped %s: %s", d["_id"], e)
        await asyncio.sleep(REMATCH_PAUSE_S)
    log.info("sound rematch done: %s drops", done)


@router.post("/admin/rematch")
async def rematch_sounds(tasks: BackgroundTasks, _: str = Depends(require_scope("content")), db=Depends(get_database)):
    """Re-picks the track on every text drop nobody chose one for (after adding or tagging sounds)."""
    total = await db["drops"].count_documents(_rematch_query())
    tasks.add_task(_rematch, db)
    return {"queued": total}


@router.get("/admin")
async def list_all_sounds(_: str = Depends(require_scope("content")), db=Depends(get_database)):
    docs = await db["sounds"].find({}).sort("created_at", -1).to_list(1000)
    return {"sounds": [_out(d) for d in docs]}


@router.post("/admin", status_code=201)
async def add_sound(
    file: UploadFile = File(...),
    title: str = Form(...),
    mood: str = Form("any"),   # ignored; older dashboards still send it
    moods: str = Form(""),     # comma-separated, from sound_match.MOODS
    energy: str = Form("medium"),
    admin_id: str = Depends(require_scope("content")),
    db=Depends(get_database),
):
    title = title.strip()[:80]
    if not title:
        raise HTTPException(status_code=400, detail="Give the sound a title.")
    ctype = (file.content_type or "").lower()
    if ctype not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Only mp3 or m4a files.")
    r2_storage.require_configured()
    contents = await file.read()
    if len(contents) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File too large. Max 5MB.")
    try:
        url = r2_storage.upload_bytes(contents, "audio", ctype)
    except Exception:
        raise HTTPException(status_code=500, detail="Upload failed. Try again.")

    doc = {
        "title": title,
        "mood": "any",
        "moods": sound_match.clean_moods(moods.split(",")),
        "energy": sound_match.clean_energy(energy),
        "url": url,
        "active": True,
        "created_by": admin_id,
        "created_at": datetime.now(timezone.utc),
    }
    res = await db["sounds"].insert_one(doc)
    doc["_id"] = res.inserted_id
    await audit(db, admin_id, "sound.create", "sound", None)
    return _out(doc)


class SoundPatch(BaseModel):
    title: Optional[str] = None
    mood: Optional[str] = None     # ignored; sounds no longer have a card style
    moods: Optional[list] = None
    energy: Optional[str] = None
    active: Optional[bool] = None


@router.patch("/admin/{sound_id}")
async def edit_sound(
    sound_id: str,
    data: SoundPatch,
    admin_id: str = Depends(require_scope("content")),
    db=Depends(get_database),
):
    changes: dict = {}
    if data.title is not None:
        t = data.title.strip()[:80]
        if not t:
            raise HTTPException(status_code=400, detail="Give the sound a title.")
        changes["title"] = t
    if data.active is not None:
        changes["active"] = data.active
    if data.moods is not None:
        changes["moods"] = sound_match.clean_moods(data.moods)
    if data.energy is not None:
        changes["energy"] = sound_match.clean_energy(data.energy)
    if not changes:
        raise HTTPException(status_code=400, detail="Nothing to change.")
    doc = await db["sounds"].find_one_and_update(
        {"_id": _oid(sound_id)}, {"$set": changes}, return_document=True
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Sound not found.")
    await audit(db, admin_id, "sound.update", "sound", sound_id)
    return _out(doc)


@router.delete("/admin/{sound_id}")
async def delete_sound(sound_id: str, admin_id: str = Depends(require_scope("content")), db=Depends(get_database)):
    doc = await db["sounds"].find_one_and_delete({"_id": _oid(sound_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Sound not found.")
    r2_storage.delete_by_url(doc.get("url"))
    await audit(db, admin_id, "sound.delete", "sound", sound_id)
    return {"ok": True}
