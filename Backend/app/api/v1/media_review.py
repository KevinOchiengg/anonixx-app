"""Admin review of member photos and videos. They're held as mature (hidden from guests, the app
stores and Google) until an admin marks each one safe or adult (utils/content_mode.py)."""
from datetime import datetime, timezone
from typing import Literal

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.database import get_database
from app.dependencies import require_scope
from app.utils.audit import audit
from app.utils.content_mode import (
    REVIEW_ADULT, REVIEW_PENDING, REVIEW_SAFE, classify_sensitivity, needs_media_review,
)

router = APIRouter(tags=["admin"])

_MEDIA = {"is_admin_drop": {"$ne": True}, "$or": [{"media_url": {"$nin": [None, ""]}}, {"images.0": {"$exists": True}}]}


async def hold_existing(db) -> int:
    """Once: every member photo or video not yet checked is held until an admin checks it."""
    res = await db["drops"].update_many(
        {**_MEDIA, "media_review": {"$exists": False}},
        {"$set": {"media_review": REVIEW_PENDING, "sensitivity": "mature"}},
    )
    return res.modified_count


async def ensure_indexes(db) -> None:
    await db["drops"].create_index([("media_review", 1), ("created_at", -1)], background=True)


class Verdict(BaseModel):
    verdict: Literal["safe", "adult"]


def _item(d: dict) -> dict:
    return {
        "id": str(d["_id"]),
        "kind": d.get("kind") or "confession",
        "media_type": d.get("media_type"),
        "media_url": d.get("media_url"),
        "images": d.get("images") or [],
        "cover_url": d.get("cover_url") or d.get("card_image_url"),
        "text": d.get("confession") or "",
        "name": d.get("sender_anonymous_name") or "Anonymous",
        "created_at": d["created_at"].isoformat() if isinstance(d.get("created_at"), datetime) else None,
        "review": d.get("media_review"),
    }


@router.get("/admin/media-review", summary="Member photos and videos waiting to be checked (or already checked)")
async def list_media(
    status: Literal["pending", "safe", "adult"] = Query("pending"),
    skip: int = Query(0, ge=0),
    limit: int = Query(24, ge=1, le=60),
    admin_id: str = Depends(require_scope("moderation")),
    db=Depends(get_database),
):
    q = {"media_review": status, "is_active": True}
    rows = await db["drops"].find(q).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    total = await db["drops"].count_documents(q)
    pending = total if status == REVIEW_PENDING else await db["drops"].count_documents({"media_review": REVIEW_PENDING, "is_active": True})
    return {"items": [_item(d) for d in rows], "total": total, "skip": skip, "limit": limit, "pending": pending}


@router.post("/admin/media-review/{drop_id}", summary="Mark a member photo or video safe (guests can see it) or adult")
async def review_media(
    drop_id: str,
    body: Verdict,
    admin_id: str = Depends(require_scope("moderation")),
    db=Depends(get_database),
):
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(404, "Drop not found")
    drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    if not drop or not needs_media_review(drop):
        raise HTTPException(404, "Drop not found")
    if body.verdict == "adult":
        sensitivity = "mature"
    elif drop.get("kind") == "hookup":
        sensitivity = "general"
    else:   # the words and the poster's own tick still count
        sensitivity = classify_sensitivity(drop.get("confession"), marked_mature=bool(drop.get("blur")))
    await db["drops"].update_one(
        {"_id": drop["_id"]},
        {"$set": {"media_review": REVIEW_SAFE if body.verdict == "safe" else REVIEW_ADULT, "sensitivity": sensitivity,
                  "media_reviewed_at": datetime.now(timezone.utc), "media_reviewed_by": admin_id}},
    )
    await audit(db, admin_id, f"drop.media_{body.verdict}", "drop", drop_id)
    return {"ok": True, "sensitivity": sensitivity}
