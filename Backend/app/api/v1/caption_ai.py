"""AI captions for official photo and video drops (super admin): the on/off switch and settings, progress,
recent results with restore, and performance. The worker is app/tasks/ai_captioner.py; the engine is
app/services/caption_intel.py. The caption bank stays at /admin/captions."""
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.config import settings
from app.database import get_database
from app.dependencies import require_super_admin
from app.services import caption_intel as engine
from app.utils.audit import audit

router = APIRouter(prefix="/caption-ai", tags=["Caption AI"])

GROUPS = {"style": "caption_meta.style", "emotion": "caption_meta.emotion",
          "hook": "caption_meta.hook_type", "cta": "caption_meta.cta_type"}
# A group needs at least this much before it can be called the leader.
MIN_POSTS, MIN_VIEWS = 5, 500


class SettingsBody(BaseModel):
    auto: Optional[bool] = None
    emoji: Optional[str] = None
    max_length: Optional[int] = None
    affiliate: Optional[bool] = None
    categories: Optional[list[str]] = None
    daily_limit: Optional[int] = None


@router.get("/settings")
async def get_settings(_: str = Depends(require_super_admin), db = Depends(get_database)):
    from app.utils.ad_targeting import ADULT_INTERESTS, INTERESTS
    return {
        "settings": await engine.load_settings(db),
        "ready": bool(settings.ANTHROPIC_API_KEY),
        "categories": [{"id": k, "label": v["label"]} for k, v in INTERESTS.items() if k not in ADULT_INTERESTS],
    }


@router.put("/settings")
async def put_settings(body: SettingsBody, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    patch = body.model_dump(exclude_none=True)
    if "auto" in patch:
        await audit(db, admin_id, "caption_ai.on" if patch["auto"] else "caption_ai.off", "settings", engine.SETTINGS_ID)
    return {"settings": await engine.save_settings(db, patch)}


@router.get("/status")
async def status(_: str = Depends(require_super_admin), db = Depends(get_database)):
    """Progress, and the latest drops the AI captioned (with the caption they had before)."""
    cfg = await engine.load_settings(db)
    counts = {s["_id"]: s["n"] for s in await db["drops"].aggregate([
        {"$match": {"is_admin_drop": True, "caption_ai_status": {"$exists": True}}},
        {"$group": {"_id": "$caption_ai_status", "n": {"$sum": 1}}},
    ]).to_list(10)}
    recent = await db["drops"].find(
        {"is_admin_drop": True, "caption_ai_status": {"$exists": True}},
        {"confession": 1, "caption_original": 1, "caption_ai_status": 1, "caption_ai_at": 1, "caption_meta": 1,
         "offer_id": 1, "media_type": 1, "cover_url": 1, "media_url": 1, "images": 1},
    ).sort("caption_ai_at", -1).limit(30).to_list(30)
    return {
        "on": cfg["auto"], "ready": bool(settings.ANTHROPIC_API_KEY),
        "waiting": await db["drops"].count_documents(engine.pending_query()),
        "today": await engine.used_today(db), "daily_limit": cfg["daily_limit"],
        "counts": counts,
        "recent": [{
            "id": str(d["_id"]), "status": d.get("caption_ai_status"),
            "at": d["caption_ai_at"].replace(tzinfo=timezone.utc).isoformat() if d.get("caption_ai_at") else None,
            "caption": d.get("confession") or "", "original": d.get("caption_original"),
            "style": (d.get("caption_meta") or {}).get("style"), "emotion": (d.get("caption_meta") or {}).get("emotion"),
            "tones": (d.get("caption_meta") or {}).get("tones") or [], "has_offer": bool(d.get("offer_id")),
            "thumb": d.get("cover_url") or ((d.get("images") or [None])[0]) or (d.get("media_url") if d.get("media_type") == "image" else None),
        } for d in recent],
    }


@router.post("/restore/{drop_id}")
async def restore(drop_id: str, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Puts back the drop's caption from before the AI; the AI won't touch it again."""
    if not await engine.restore(db, drop_id):
        raise HTTPException(404, "Nothing to restore on that drop.")
    await audit(db, admin_id, "caption_ai.restore", "drop", drop_id)
    return {"ok": True}


@router.post("/redo/{drop_id}")
async def redo(drop_id: str, _: str = Depends(require_super_admin), db = Depends(get_database)):
    """Queues a drop to be captioned again on the next round."""
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(404, "Drop not found.")
    res = await db["drops"].update_one(
        {"_id": ObjectId(drop_id), "is_admin_drop": True},
        {"$unset": {"caption_ai_at": "", "caption_ai_status": "", "caption_ai_tries": ""}},
    )
    if not res.matched_count:
        raise HTTPException(404, "Drop not found.")
    return {"ok": True}


def _rate(part: float, whole: float) -> Optional[float]:
    return round(part / whole * 100, 2) if whole else None


@router.get("/report")
async def report(days: int = Query(30, ge=1, le=365), _: str = Depends(require_super_admin), db = Depends(get_database)):
    """How AI-captioned official drops perform, grouped by style, emotion, hook and CTA."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    match = {"is_admin_drop": True, "caption_meta.ai": True, "caption_ai_at": {"$gte": since}}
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
        {"$match": {"at": {"$gte": since}, "opening": {"$ne": ""}, "chosen": True}},
        {"$group": {"_id": "$opening", "n": {"$sum": 1}}},
        {"$match": {"n": {"$gte": 3}}}, {"$sort": {"n": -1}}, {"$limit": 10},
    ]).to_list(10)
    spend = await db["caption_analyses"].aggregate([
        {"$match": {"created_at": {"$gte": since}}},
        {"$group": {"_id": None, "n": {"$sum": 1}, "usd": {"$sum": {"$ifNull": ["$usage.cost_usd", 0]}}}},
    ]).to_list(1)
    out["repeated_openings"] = [{"opening": t["_id"], "count": t["n"]} for t in tired]
    out["spend"] = {"analyses": spend[0]["n"], "usd": round(spend[0]["usd"], 2)} if spend else {"analyses": 0, "usd": 0}
    out["note"] = ("Older drops count views from before their AI caption too. "
                   "Sales from offers are entered on the Ads page; they aren't reported per drop.")
    return out


async def ensure_indexes(db) -> None:
    await db["caption_analyses"].create_index([("created_at", -1)], background=True)
    await db["caption_history"].create_index([("at", -1)], background=True)
    await db["caption_history"].create_index("analysis_id", background=True)
    await db["drops"].create_index([("is_admin_drop", 1), ("caption_ai_at", -1)], background=True)
