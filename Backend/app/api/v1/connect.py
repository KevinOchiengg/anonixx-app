"""Anonymous profile: the read-only sheet shown when tapping someone's name."""
from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime, timezone
from bson import ObjectId

from app.database import get_database
from app.dependencies import get_current_user_id

router = APIRouter(prefix="/connect", tags=["Connect"])


# ==================== HELPERS ====================

async def get_user_by_anonymous_name(anonymous_name: str, db):
    """Look up a user by their anonymous_name"""
    return await db["users"].find_one({"anonymous_name": anonymous_name})


# ==================== ANONYMOUS PROFILE ====================

# Declared before /profile/{anonymous_name} so "id" is never swallowed as a name.
@router.get("/profile/id/{user_id}")
async def get_anonymous_profile_by_id(
    user_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Profile by user id (preferred: names aren't unique)."""
    try:
        user = await db["users"].find_one({"_id": ObjectId(user_id)})
    except Exception:
        user = None
    if not user:
        raise HTTPException(status_code=404, detail="Profile not found")
    return await _build_anonymous_profile(user, current_user_id, db)


@router.get("/profile/{anonymous_name}")
async def get_anonymous_profile(
    anonymous_name: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Profile by name, for older app builds. Prefer /profile/id/{user_id}."""
    user = await get_user_by_anonymous_name(anonymous_name, db)

    if not user:
        raise HTTPException(status_code=404, detail="Profile not found")

    return await _build_anonymous_profile(user, current_user_id, db)


async def _build_anonymous_profile(user: dict, current_user_id: str, db) -> dict:
    """Shared profile payload for both lookup routes."""
    target_id = str(user["_id"])

    # Viewing yourself is allowed — it doubles as a "this is how others see
    # you" preview.
    is_self = target_id == current_user_id

    # Get confession count
    confession_count = await db["drops"].count_documents({
        "sender_id": target_id,
    })

    # Join date — month + year only
    created_at = user.get("created_at", datetime.now(timezone.utc))
    join_date = created_at.strftime("%B %Y")

    # How many people they've actually linked up with.
    connections_count = await db["drop_connections"].count_documents({
        "$or": [{"sender_id": target_id}, {"unlocker_id": target_id}]
    })

    # Posting streak — the "shows up consistently" signal.
    streak_doc = await db["confession_streaks"].find_one(
        {"user_id": target_id}, {"streak": 1, "longest_streak": 1}
    ) or {}

    likes = await db["drops"].aggregate([
        {"$match": {"sender_id": target_id}},
        {"$group": {"_id": None, "n": {"$sum": "$likes_count"}}},
    ]).to_list(1)
    reactions_received = likes[0]["n"] if likes else 0

    # County + country only, never anything that narrows someone to a neighbourhood.
    location = ", ".join(
        v for v in [user.get("location_county"), user.get("location_country")]
        if v and str(v).strip()
    ) or None

    # Coarse recency instead of an exact timestamp — enough to know whether
    # a reply is likely, without publishing someone's activity pattern.
    from app.websockets.events import is_user_online
    is_online = is_user_online(target_id)
    last_seen = None
    if not is_online and user.get("last_login"):
        ll = user["last_login"]
        if ll.tzinfo is None:
            ll = ll.replace(tzinfo=timezone.utc)
        days = (datetime.now(timezone.utc) - ll).days
        last_seen = (
            "Active today"      if days <= 0 else
            "Active yesterday"  if days == 1 else
            f"Active {days} days ago" if days < 7 else
            "Active this month" if days < 31 else
            "Active a while ago"
        )

    # The gallery they set up for their chat (up to 3 items) — shown as a
    # preview so someone can decide whether to send a Link Up request.
    chat_profile = await db["chat_profiles"].find_one({"user_id": target_id}, {"gallery": 1}) or {}
    gallery = [
        {"media_url": g["media_url"], "media_type": g.get("media_type", "image")}
        for g in (chat_profile.get("gallery") or [])[:3]
        if g.get("media_url")
    ]

    return {
        "user_id": target_id,               # internal id — needed for Link Up routing
        "is_self": is_self,                 # viewing your own profile preview
        "anonymous_name": user["anonymous_name"],
        "avatar_url": user.get("avatar_url"),   # real photo if set — client falls back to initials
        "confession_count": confession_count,
        "connections_count": connections_count,
        "reactions_received": reactions_received,
        "streak": streak_doc.get("streak", 0),
        "longest_streak": streak_doc.get("longest_streak", 0),
        "join_date": join_date,
        "location": location,
        "is_premium": bool(user.get("is_premium")),
        "is_online": is_online,
        "last_seen": last_seen,
        "gallery": gallery,
        "gender": user.get("gender"),       # male | female | nonbinary | prefer_not_to_say | null
    }

