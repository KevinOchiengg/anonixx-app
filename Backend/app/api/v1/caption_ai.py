"""AI captions for official video and photo drops (Post Studio), with settings and performance for super admins.
Engine: app/services/caption_intel.py. The caption bank stays at /admin/captions."""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.v1.drops import own_file
from app.database import get_database
from app.dependencies import require_scope, require_super_admin
from app.services import caption_intel as engine
from app.utils.auto_caption import pick as bank_pick

router = APIRouter(prefix="/caption-ai", tags=["Caption AI"])

GROUPS = {"style": "caption_meta.style", "emotion": "caption_meta.emotion",
          "hook": "caption_meta.hook_type", "cta": "caption_meta.cta_type"}
# A group needs at least this much before it can be called the leader.
MIN_POSTS, MIN_VIEWS = 5, 500


class AnalyseBody(BaseModel):
    media_url: Optional[str] = Field(None, max_length=2000)       # a video
    images: Optional[list[str]] = Field(None, max_length=10)      # or the photos of one post, in order
    start: float = 0
    end: float = 0
    tones: Optional[list[str]] = None
    objective: Optional[str] = None
    emoji: Optional[str] = None
    regenerate: bool = False


class SettingsBody(BaseModel):
    enabled: Optional[bool] = None
    tones: Optional[list[str]] = None
    objective: Optional[str] = None
    emoji: Optional[str] = None
    max_length: Optional[int] = None
    options: Optional[int] = None
    affiliate: Optional[bool] = None
    categories: Optional[list[str]] = None
    frames: Optional[int] = None


@router.post("/analyse")
async def analyse(body: AnalyseBody, user_id: str = Depends(require_scope("content")), db = Depends(get_database)):
    """Official drops: scene, emotions, caption options and at most one verified offer."""
    photos = [p for p in body.images or [] if p]
    if not photos and not body.media_url:
        raise HTTPException(400, "Add a video or photos first.")
    if not all(own_file(u) for u in (photos or [body.media_url])):
        raise HTTPException(400, "Upload the media first.")
    try:
        out = await engine.analyse(
            db, user_id=user_id, url=None if photos else body.media_url, photos=photos or None,
            edit={"start": body.start, "end": body.end},
            regenerate=body.regenerate, overrides={"tones": body.tones, "objective": body.objective, "emoji": body.emoji},
        )
    except engine.EngineUnavailable:
        raise HTTPException(503, "AI captions are switched off.")
    except engine.EngineFailed as e:
        raise HTTPException(502, str(e))
    if out["status"] == "explicit":
        doc = await bank_pick(db, mature=True)
        out["bank_caption"] = (doc or {}).get("text")
    return out


@router.get("/settings")
async def get_settings(_: str = Depends(require_scope("content")), db = Depends(get_database)):
    from app.utils.ad_targeting import ADULT_INTERESTS, INTERESTS
    return {
        "settings": await engine.load_settings(db),
        "tones": engine.TONES,
        "objectives": engine.OBJECTIVES,
        "categories": [{"id": k, "label": v["label"]} for k, v in INTERESTS.items() if k not in ADULT_INTERESTS],
    }


@router.put("/settings")
async def put_settings(body: SettingsBody, _: str = Depends(require_super_admin), db = Depends(get_database)):
    return {"settings": await engine.save_settings(db, body.model_dump(exclude_none=True))}


def _rate(part: float, whole: float) -> Optional[float]:
    return round(part / whole * 100, 2) if whole else None


@router.get("/report")
async def report(days: int = Query(30, ge=1, le=365), _: str = Depends(require_super_admin), db = Depends(get_database)):
    """How AI-captioned official drops perform, grouped by style, emotion, hook and CTA."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    match = {"is_admin_drop": True, "caption_meta.ai": True, "created_at": {"$gte": since}}
    out: dict = {"days": days, "groups": {}}
    for name, field in GROUPS.items():
        rows = await db["drops"].aggregate([
            {"$match": match},
            {"$group": {
                "_id": f"${field}", "posts": {"$sum": 1},
                "views": {"$sum": {"$ifNull": ["$views_count", 0]}},
                "likes": {"$sum": {"$ifNull": ["$likes_count", 0]}},
                "comments": {"$sum": {"$ifNull": ["$thread_count", 0]}},
                "shares": {"$sum": {"$ifNull": ["$shares_count", 0]}},
                "saves": {"$sum": {"$ifNull": ["$saves_count", 0]}},
                "watches": {"$sum": {"$ifNull": ["$ws.n", 0]}},
                "full": {"$sum": {"$ifNull": ["$ws.done", 0]}},
                "offer_views": {"$sum": {"$cond": [{"$ifNull": ["$offer_id", False]}, {"$ifNull": ["$views_count", 0]}, 0]}},
                "offer_taps": {"$sum": {"$ifNull": ["$offer_taps", 0]}},
            }},
            {"$sort": {"posts": -1}},
        ]).to_list(50)
        groups = []
        for r in rows:
            acts = r["likes"] + r["comments"] + r["shares"] + r["saves"]
            groups.append({
                "key": r["_id"] or "unknown", "posts": r["posts"], "views": r["views"],
                "likes": r["likes"], "comments": r["comments"], "shares": r["shares"], "saves": r["saves"],
                "engagement_rate": _rate(acts, r["views"]),
                "completion_rate": _rate(r["full"], r["watches"]),
                "offer_ctr": _rate(r["offer_taps"], r["offer_views"]),
                "offer_taps": r["offer_taps"],
                "enough_data": r["posts"] >= MIN_POSTS and r["views"] >= MIN_VIEWS,
            })
        ranked = [g for g in groups if g["enough_data"] and g["engagement_rate"] is not None]
        leader = max(ranked, key=lambda g: g["engagement_rate"])["key"] if len(ranked) >= 2 else None
        out["groups"][name] = {"rows": groups, "leader": leader}

    tired = await db["caption_history"].aggregate([
        {"$match": {"at": {"$gte": since}, "opening": {"$ne": ""}}},
        {"$group": {"_id": "$opening", "n": {"$sum": 1}}},
        {"$match": {"n": {"$gte": 3}}}, {"$sort": {"n": -1}}, {"$limit": 10},
    ]).to_list(10)
    spend = await db["caption_analyses"].aggregate([
        {"$match": {"created_at": {"$gte": since}}},
        {"$group": {"_id": None, "n": {"$sum": 1}, "usd": {"$sum": {"$ifNull": ["$usage.cost_usd", 0]}}}},
    ]).to_list(1)
    out["repeated_openings"] = [{"opening": t["_id"], "count": t["n"]} for t in tired]
    out["spend"] = {"analyses": spend[0]["n"], "usd": round(spend[0]["usd"], 2)} if spend else {"analyses": 0, "usd": 0}
    out["note"] = "Sales from offers are entered on the Ads page; they aren't reported per drop."
    return out


async def ensure_indexes(db) -> None:
    await db["caption_analyses"].create_index([("key", 1), ("created_at", -1)], background=True)
    await db["caption_history"].create_index([("at", -1)], background=True)
    await db["caption_history"].create_index("analysis_id", background=True)
