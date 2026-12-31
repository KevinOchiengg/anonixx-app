"""Social publishing queue: list, stats and manual trigger (admin), plus which platforms are set up."""

import asyncio
import logging
from datetime import datetime, timezone
from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.database import get_database
from app.dependencies import get_current_user_id, require_admin, require_super_admin
from app.utils.content_mode import REVIEW_ADULT, REVIEW_SAFE, needs_media_review
from app.services.share_file import shareable
from app.tasks.publisher_worker import publisher_worker
from app.services.tiktok_publisher    import tiktok_publisher
from app.services.facebook_publisher  import facebook_publisher
from app.services.instagram_publisher import instagram_publisher
from app.services.x_publisher         import x_publisher
from app.services.telegram_publisher  import telegram_publisher
from app.services                     import social_file
from app.services.social_links        import drop_link
from app.utils                        import r2_storage

from app.dependencies import require_scope
router = APIRouter(prefix="/publisher", tags=["publisher"])
log = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _fmt(doc: dict) -> dict:
    """Serialize ObjectId → str and normalise datetimes."""
    doc["id"] = str(doc.pop("_id"))
    doc.pop("claim", None)
    for key in ("submitted_at", "processed_at", "next_retry_at", "processing_started_at", "rejected_at"):
        val = doc.get(key)
        if isinstance(val, datetime):
            doc[key] = val.isoformat()
    return doc


# ── Queue list ────────────────────────────────────────────────────
@router.get("/queue")
async def list_queue(
    status: Optional[str] = Query(
        None,
        description="Filter by status: queued | processing | posted | partial | failed | failed_permanent | unconfirmed | skipped",
    ),
    limit:  int = Query(50, ge=1, le=200),
    skip:   int = Query(0,  ge=0),
    db      = Depends(get_database),
    _       = Depends(require_scope("content")),
):
    """List publisher queue entries, newest first."""
    query = {}
    if status:
        query["status"] = status

    cursor = (
        db["publisher_queue"]
        .find(query)
        .sort("submitted_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = await cursor.to_list(length=limit)
    total = await db["publisher_queue"].count_documents(query)

    return {
        "items": [_fmt(i) for i in items],
        "total": total,
        "skip":  skip,
        "limit": limit,
    }


# ── Stats ─────────────────────────────────────────────────────────
@router.get("/stats")
async def publisher_stats(
    db = Depends(get_database),
    _  = Depends(require_scope("content")),
):
    """Aggregate queue counts by status — useful for a publisher dashboard."""
    pipeline = [{"$group": {"_id": "$status", "count": {"$sum": 1}}}]
    rows     = await db["publisher_queue"].aggregate(pipeline).to_list(length=20)
    counts   = {row["_id"]: row["count"] for row in rows}

    return {
        "queued":           counts.get("queued",           0),
        "processing":       counts.get("processing",       0),
        "posted":           counts.get("posted",           0),
        "partial":          counts.get("partial",          0),
        "unconfirmed":      counts.get("unconfirmed",      0),
        "failed":           counts.get("failed",           0),
        "failed_permanent": counts.get("failed_permanent", 0),
        "rejected":         counts.get("rejected",         0),
        "total":            sum(counts.values()),
    }


# ── Manual trigger ────────────────────────────────────────────────
@router.post("/trigger")
async def trigger_worker_batch(
    _  = Depends(require_scope("content")),
):
    """Run one publishing batch now."""
    await publisher_worker.process_batch()
    return {"message": "Worker batch triggered. Check /publisher/queue for results."}


@router.get("/health")
async def publisher_health(_= Depends(get_current_user_id)):
    """Which social platforms have credentials set."""
    return {
        "tiktok":    tiktok_publisher.is_configured(),
        "facebook":  facebook_publisher.is_configured(),
        "instagram": instagram_publisher.is_configured(),
        "x":         x_publisher.is_configured(),
        "telegram":  telegram_publisher.is_configured(),
    }


# ── Super admin: post one drop to our pages now ───────────────────
PAGES = (("instagram", "Instagram", instagram_publisher), ("facebook", "Facebook", facebook_publisher),
         ("tiktok", "TikTok", tiktok_publisher), ("x", "X", x_publisher))
TELEGRAM = ("telegram", "Telegram", telegram_publisher)   # has its own button in Share, not a row in PAGES


_running: set = set()


class PagesPostBody(BaseModel):
    platforms: List[Literal["instagram", "facebook", "tiktok", "x", "telegram"]] = Field(min_length=1)
    caption: str = Field("", max_length=2000)


async def _drop_for_pages(db, drop_id: str) -> dict:
    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        drop = None
    if not drop:
        raise HTTPException(404, "Drop not found.")
    return drop


def _blocked(drop: dict) -> Optional[str]:
    """Why a drop can't go to our pages, or None. Members' photos, videos and voices need their OK.
    18+ isn't a block here: the super admin decides."""
    if drop.get("moderation_status") == "hidden":
        return "This drop is under review."
    if drop.get("kind") == "hookup":
        return "Link up drops stay on Anonixx."
    if drop.get("paywall"):
        return "Paid drops stay on Anonixx."
    own = drop.get("is_admin_drop") or drop.get("publisher_opt_in")
    if not own and (drop.get("media_type") or "text") != "text":
        return "A member's photo, video or voice goes out only when they share it."
    if needs_media_review(drop) and drop.get("media_review") not in (REVIEW_SAFE, REVIEW_ADULT):
        return "Check this photo or video in the review queue first."
    return None


def _blocked_by_hand(drop: dict) -> Optional[str]:
    """Why a drop's file can't be shared by hand. Voices are open to that already (Share as video)."""
    if drop.get("media_type") == "voice":
        drop = {**drop, "publisher_opt_in": True, "media_review": REVIEW_SAFE}
    if not drop.get("is_active", True):
        return "This drop has been removed."
    if not drop.get("media_type") and not (drop.get("confession") or "").strip():
        return "There's nothing in this drop to share."
    return _blocked(drop)


async def _card(db, drop: dict) -> Optional[str]:
    from app.services.card_generator import generate_teaser_card, is_current, upload_teaser_card
    if is_current(drop.get("card_image_url")):
        return drop["card_image_url"]
    try:
        url = upload_teaser_card(await generate_teaser_card(drop), str(drop["_id"]))
    except Exception:
        log.exception("Teaser card failed for drop %s", drop["_id"])
        return drop.get("card_image_url")
    if url:
        await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {"card_image_url": url}})
    return url or drop.get("card_image_url")


def _job_out(job: Optional[dict]) -> Optional[dict]:
    if not job:
        return None
    return {
        "id": str(job["_id"]),
        "status": job.get("status"),
        "error": job.get("error"),
        "only": job.get("only") or [],
        "platforms": {p: {k: r.get(k) for k in ("status", "url", "error", "reason", "link_to_add")} for p, r in (job.get("platforms") or {}).items()},
    }


async def _went_live(db, drop_id: str) -> dict:
    """The last time our own publishing put this drop on each platform."""
    history = await db["publisher_queue"].find(
        {"drop_id": drop_id, "platforms": {"$exists": True}}, {"platforms": 1, "processed_at": 1},
    ).sort("processed_at", -1).to_list(50)
    last: dict = {}
    for row in history:
        for p, r in (row.get("platforms") or {}).items():
            if r.get("status") in ("posted", "unconfirmed") and p not in last:
                when = row.get("processed_at")
                last[p] = {"at": when.isoformat() if isinstance(when, datetime) else when, "url": r.get("url"),
                           "unconfirmed": r["status"] == "unconfirmed", "link_to_add": r.get("link_to_add")}
    return last


@router.get("/drops/{drop_id}")
async def pages_status(drop_id: str, db=Depends(get_database), _=Depends(require_super_admin)):
    """What posting this drop to our pages would look like, and where it already went."""
    drop = await _drop_for_pages(db, drop_id)
    blocked = _blocked(drop)
    media = (drop.get("media_type") or "text").lower()
    if media in ("video", "image") and not shareable(drop, mature_ok=True):
        media = "text"
    preview = drop.get("cover_url") or drop.get("image_url") or (drop.get("images") or [None])[0]
    if media not in ("video", "image") or not preview:
        preview = await _card(db, drop) if not blocked else drop.get("card_image_url")

    last = await _went_live(db, drop_id)
    job = await db["publisher_queue"].find_one(
        {"drop_id": drop_id, "manual": True}, sort=[("submitted_at", -1)],
    )
    return {
        "blocked": blocked,
        "media": media,
        "preview_url": preview,
        "caption": drop.get("social_caption") or drop.get("confession") or "",
        "instagram_left": await instagram_publisher.posts_left(),
        "pages": [{"id": pid, "label": label, "ready": pub.is_configured(), "last": last.get(pid)} for pid, label, pub in PAGES],
        "job": _job_out(job) if job and job.get("status") in ("queued", "processing") else None,
    }


@router.post("/drops/{drop_id}")
async def pages_post(drop_id: str, body: PagesPostBody, db=Depends(get_database), admin_id: str = Depends(require_super_admin)):
    """Post a drop to the chosen pages now. Returns the job to follow."""
    drop = await _drop_for_pages(db, drop_id)
    blocked = _blocked(drop)
    if blocked:
        raise HTTPException(400, blocked)
    ready = {pid for pid, _, pub in (*PAGES, TELEGRAM) if pub.is_configured()}
    platforms = [p for p in dict.fromkeys(body.platforms) if p in ready]
    if not platforms:
        raise HTTPException(400, "Those pages aren't connected.")
    busy = await db["publisher_queue"].find_one({"drop_id": drop_id, "manual": True, "only": {"$in": platforms}, "status": {"$in": ["queued", "processing"]}})
    if busy:
        return {"job": _job_out(busy)}

    entry = {
        "_id": ObjectId(),
        "drop_id": drop_id,
        "sender_id": admin_id,
        "theme": drop.get("theme"),
        "media_type": drop.get("media_type"),
        "confession": body.caption.strip() or drop.get("social_caption") or drop.get("confession") or "",
        "media_url": drop.get("media_download_url") or drop.get("media_url"),
        "teaser_image_url": await _card(db, drop) if platforms != ["telegram"] else None,
        "submitted_at": _now(),
        "status": "queued",
        "retry_count": 0,
        "manual": True,
        "only": platforms,
    }
    await db["publisher_queue"].insert_one(entry)
    task = asyncio.create_task(publisher_worker._process_entry(dict(entry)), name=f"pub_manual_{entry['_id']}")
    _running.add(task)
    task.add_done_callback(_running.discard)
    return {"job": _job_out(entry)}


class SocialFileBody(BaseModel):
    look: social_file.Look


def _file_out(drop: dict, look: social_file.Look) -> dict:
    urls = social_file.ready(drop, look)
    status = "ready" if urls else "making" if social_file.is_making(drop, look) else "failed"
    return {"status": status, "kind": social_file.kind_of(drop), "urls": urls or [],
            "caption": drop.get("social_caption") or drop.get("confession") or "",
            "telegram": telegram_publisher.is_configured(), "x_link": drop_link(str(drop["_id"]), "x")}   # x_link: app versions from before captions went link-free


@router.post("/drops/{drop_id}/file")
async def make_social_file(drop_id: str, body: SocialFileBody, db=Depends(get_database), _=Depends(require_super_admin)):
    """Starts making the drop's file for other apps, or returns it. Follow it with the GET below."""
    drop = await _drop_for_pages(db, drop_id)
    blocked = _blocked_by_hand(drop)
    if blocked:
        raise HTTPException(400, blocked)
    if not social_file.ready(drop, body.look):
        if not r2_storage.is_configured():
            raise HTTPException(503, "File storage isn't set up on this server.")
        social_file.start(db, drop, body.look)
    return _file_out(drop, body.look)


@router.get("/drops/{drop_id}/file")
async def social_file_status(drop_id: str, look: social_file.Look, db=Depends(get_database), _=Depends(require_super_admin)):
    return _file_out(await _drop_for_pages(db, drop_id), look)


# ── "Mark as posted": other apps never tell us, so the admin does ────
HAND_APPS = ("tiktok", "x", "telegram", "clapper")
POSTED_APPS = ("instagram", "facebook", *HAND_APPS)


class HandPostBody(BaseModel):
    app: Literal["tiktok", "x", "telegram", "clapper"]
    posted: bool = True


async def _posted_out(db, drop: dict) -> dict:
    live = await _went_live(db, str(drop["_id"]))
    posted = {a: {"at": live[a]["at"], "by_hand": False} for a in POSTED_APPS if a in live and not live[a]["unconfirmed"]}
    for app, when in (drop.get("social_posted") or {}).items():
        posted[app] = {"at": when.isoformat(), "by_hand": True}
    return {"posted": posted}


@router.get("/drops/{drop_id}/posted")
async def hand_posts(drop_id: str, db=Depends(get_database), _=Depends(require_super_admin)):
    """Which apps this drop is already on."""
    return await _posted_out(db, await _drop_for_pages(db, drop_id))


@router.post("/drops/{drop_id}/posted")
async def mark_hand_post(drop_id: str, body: HandPostBody, db=Depends(get_database), _=Depends(require_super_admin)):
    """Marks the drop as posted on an app, or takes the mark off."""
    drop = await _drop_for_pages(db, drop_id)
    field = f"social_posted.{body.app}"
    change = {"$set": {field: _now()}} if body.posted else {"$unset": {field: ""}}
    await db["drops"].update_one({"_id": drop["_id"]}, change)
    return await _posted_out(db, await _drop_for_pages(db, drop_id))


@router.get("/jobs/{job_id}")
async def pages_job(job_id: str, db=Depends(get_database), _=Depends(require_super_admin)):
    try:
        job = await db["publisher_queue"].find_one({"_id": ObjectId(job_id), "manual": True})
    except Exception:
        job = None
    if not job:
        raise HTTPException(404, "Not found.")
    return {"job": _job_out(job)}
