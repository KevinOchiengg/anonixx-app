from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional
from datetime import date, datetime, timezone
from bson import ObjectId

from app.database import get_database
from app.dependencies import get_current_user_id
from app.websockets.activity import emit_profile_viewed
from app.api.v1.auth import _is_adult
from app.api.v1.drops import VALID_REPORT_REASONS

router = APIRouter(prefix="/users", tags=["Users"])


def _now() -> datetime:
    return datetime.now(timezone.utc)


FEED_LOCATION_SCOPES = {"off", "country", "county", "sub_county", "estate"}


class UpdateProfileRequest(BaseModel):
    interests: Optional[list[str]] = None
    anonymous_name: Optional[str] = None
    # Home location — powers the feed's location filter. Same 4-level shape
    # Drops already use (country -> county -> sub_county -> estate).
    location_country:    Optional[str] = None
    location_county:     Optional[str] = None
    location_sub_county: Optional[str] = None
    location_estate:     Optional[str] = None
    # "off" | "country" | "county" | "sub_county" | "estate"
    feed_location_scope: Optional[str] = None
    # Local first: confessions from the viewer's country lead the feed (utils/feed_mix.py). On by default.
    local_first: Optional[bool] = None


class VerifyAgeRequest(BaseModel):
    # The 18+ tick (new clients) or a date of birth (older clients).
    date_of_birth:   Optional[date] = None
    adult_confirmed: bool = False


class ReportUserRequest(BaseModel):
    reason: str
    note: Optional[str] = None


class PushTokenRequest(BaseModel):
    token: str
    call_ui: bool = False   # the app can ring full screen from a silent call push


@router.get("/me")
async def get_current_user(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Get current user profile"""
    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    return {
        "id":             str(user["_id"]),
        "email":          user["email"],
        "username":       user.get("username"),
        "anonymous_name": user.get("anonymous_name"),
        "avatar_url":     user.get("avatar_url"),
        "interests":      user.get("interests", []),
        "created_at":     user["created_at"].isoformat(),
        "location_country":    user.get("location_country"),
        "location_county":     user.get("location_county"),
        "location_sub_county": user.get("location_sub_county"),
        "location_estate":     user.get("location_estate"),
        "feed_location_scope": user.get("feed_location_scope") or "off",
        "local_first":         user.get("local_first") is not False,
        "detected_country":    user.get("detected_country"),
    }


@router.put("/me")
async def update_profile(
    data: UpdateProfileRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Update user profile"""
    update_data = {}

    if data.interests is not None:
        update_data["interests"] = data.interests

    if data.anonymous_name is not None:
        update_data["anonymous_name"] = data.anonymous_name

    if data.location_country is not None:
        update_data["location_country"] = data.location_country
    if data.location_county is not None:
        update_data["location_county"] = data.location_county
    if data.location_sub_county is not None:
        update_data["location_sub_county"] = data.location_sub_county
    if data.location_estate is not None:
        update_data["location_estate"] = data.location_estate

    if data.feed_location_scope is not None:
        if data.feed_location_scope not in FEED_LOCATION_SCOPES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid feed_location_scope. Choose from: {', '.join(sorted(FEED_LOCATION_SCOPES))}",
            )
        update_data["feed_location_scope"] = data.feed_location_scope

    if data.local_first is not None:
        update_data["local_first"] = data.local_first

    if not update_data:
        raise HTTPException(status_code=400, detail="No data to update")

    user_exists = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"_id": 1})
    if not user_exists:
        raise HTTPException(status_code=404, detail="User not found")

    await db["users"].update_one(
        {"_id": ObjectId(current_user_id)},
        {"$set": update_data}
    )

    return {"message": "Profile updated successfully"}


@router.post("/push-token")
async def register_push_token(
    data: PushTokenRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """A user's Expo push token, for every push sender."""
    await db["push_tokens"].update_one(
        {"user_id": current_user_id},
        {"$set": {"token": data.token, "call_ui": data.call_ui, "updated_at": _now()}},
        upsert=True,
    )
    return {"message": "Push token registered"}


class WebPushKeys(BaseModel):
    p256dh: str
    auth: str


class WebPushRequest(BaseModel):
    endpoint: str
    keys: WebPushKeys


class WebPushRemoveRequest(BaseModel):
    endpoint: str


@router.post("/web-push")
async def register_web_push(
    data: WebPushRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Browser notification subscription for the Anonixx website (Web Push / VAPID)."""
    if not data.endpoint.startswith("https://"):
        raise HTTPException(status_code=400, detail="Invalid subscription.")
    await db["web_push_subscriptions"].update_one(
        {"endpoint": data.endpoint},
        {"$set": {
            "user_id": current_user_id,
            "endpoint": data.endpoint,
            "keys": {"p256dh": data.keys.p256dh, "auth": data.keys.auth},
            "updated_at": _now(),
        }},
        upsert=True,
    )
    return {"message": "Notifications on"}


@router.delete("/web-push")
async def remove_web_push(
    data: WebPushRemoveRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    await db["web_push_subscriptions"].delete_one({"endpoint": data.endpoint, "user_id": current_user_id})
    return {"message": "Notifications off"}


@router.post("/me/verify-age")
async def verify_age(
    data: VerifyAgeRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """One-time 18+ confirmation for accounts made before signup asked for it."""
    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.get("age_verified"):
        return {"age_verified": True}

    if data.date_of_birth is not None and not _is_adult(data.date_of_birth):
        raise HTTPException(status_code=400, detail="Anonixx is for adults 18+")
    if data.date_of_birth is None and not data.adult_confirmed:
        raise HTTPException(status_code=400, detail="Confirm you're 18 or older.")

    fields = {"age_verified": True, "age_attested": "dob" if data.date_of_birth else "tick"}
    if data.date_of_birth:
        fields["date_of_birth"] = data.date_of_birth.isoformat()
    await db["users"].update_one({"_id": ObjectId(current_user_id)}, {"$set": fields})
    return {"age_verified": True}


@router.get("/me/blocked")
async def list_blocked_users(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """List the users the current account has blocked."""
    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    blocked_ids = user.get("blocked_user_ids", [])
    if not blocked_ids:
        return {"users": []}

    meta = user.get("blocked_meta") or {}
    object_ids = [ObjectId(uid) for uid in blocked_ids if ObjectId.is_valid(uid)]
    cursor = db["users"].find(
        {"_id": {"$in": object_ids}},
        {"_id": 1, "username": 1, "anonymous_name": 1},
    )
    users = []
    async for u in cursor:
        uid = str(u["_id"])
        m = meta.get(uid) or {}
        at = m.get("at")
        users.append({
            "id":             uid,
            "username":       u.get("username", ""),
            "anonymous_name": u.get("anonymous_name", "Anonymous"),
            "blocked_at":     at.replace(tzinfo=timezone.utc).isoformat() if at else None,
            "via":            m.get("via"),
        })
    users.sort(key=lambda x: x["blocked_at"] or "", reverse=True)
    return {"users": users}


# Where a block happened, shown in the block list.
BLOCK_SOURCES = {"chat", "your_room", "their_room", "drop"}


@router.post("/{user_id}/block")
async def block_user(
    user_id: str,
    via: Optional[str] = None,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Block a user app-wide — hides their content from your feed and Drops marketplace."""
    if user_id == current_user_id:
        raise HTTPException(status_code=400, detail="You can't block yourself")
    try:
        ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user ID")

    await db["users"].update_one(
        {"_id": ObjectId(current_user_id)},
        {
            "$addToSet": {"blocked_user_ids": user_id},
            "$set": {f"blocked_meta.{user_id}": {
                "at": datetime.now(timezone.utc),
                "via": via if via in BLOCK_SOURCES else None,
            }},
        },
    )
    # A block closes any Room threads and calls between them straight away; unblocking
    # doesn't reopen them (they'd knock again).
    from app.api.v1.drops import close_connections_between
    await close_connections_between(current_user_id, user_id, db)
    return {"message": "User blocked"}


@router.delete("/{user_id}/block")
async def unblock_user(
    user_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Unblock a previously blocked user."""
    await db["users"].update_one(
        {"_id": ObjectId(current_user_id)},
        {"$pull": {"blocked_user_ids": user_id}, "$unset": {f"blocked_meta.{user_id}": ""}},
    )
    return {"message": "User unblocked"}


@router.post("/{user_id}/report")
async def report_user(
    user_id: str,
    data: ReportUserRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Report a person (not a post). Counted on the admin user page."""
    reason = (data.reason or "").strip().lower()
    if reason not in VALID_REPORT_REASONS:
        raise HTTPException(
            status_code=400,
            detail=f"reason must be one of: {', '.join(sorted(VALID_REPORT_REASONS))}",
        )
    try:
        ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user ID")

    existing = await db["reports"].find_one({
        "reported_user_id": user_id,
        "reporter_id":       current_user_id,
    })
    if existing:
        return {"message": "Report already received. Thank you."}

    await db["reports"].insert_one({
        "_id":              ObjectId(),
        "reported_user_id": user_id,
        "reporter_id":       current_user_id,
        "reason":            reason,
        "note":              (data.note or "").strip()[:500] or None,
        "created_at":        _now(),
    })
    return {"message": "Report received. Thank you."}


@router.get("/me/moderation-history")
async def moderation_history(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The caller's drops that moderation flagged or hid (Settings > moderation history)."""
    cursor = db["drops"].find(
        {
            "sender_id": current_user_id,
            "moderation_status": {"$in": ["flagged", "hidden"]},
        },
        {"confession": 1, "moderation_status": 1, "flagged_at": 1, "created_at": 1},
    ).sort("flagged_at", -1)

    items = []
    async for d in cursor:
        items.append({
            "id":                str(d["_id"]),
            "confession":        d.get("confession"),
            "moderation_status": d.get("moderation_status"),
            "flagged_at":        d["flagged_at"].isoformat() if d.get("flagged_at") else None,
        })
    return {"items": items}


@router.get("/search")
async def search_users(
    q: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Find users by username or anonymous name for targeting a drop. Returns ids and names only."""
    q = q.strip()
    if not q:
        return {"users": []}

    regex = {"$regex": q, "$options": "i"}
    cursor = db["users"].find(
        {
            "$or": [
                {"username": regex},
                {"anonymous_name": regex},
            ],
            "_id": {"$ne": ObjectId(current_user_id)},
        },
        {"_id": 1, "username": 1, "anonymous_name": 1},
    ).limit(10)

    users = []
    async for u in cursor:
        users.append({
            "id":             str(u["_id"]),
            "username":       u.get("username", ""),
            "anonymous_name": u.get("anonymous_name", "Anonymous"),
        })

    return {"users": users}


@router.get("/{user_id}")
async def get_public_profile(
    user_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Get another user's public profile. Emits profile_viewed to the target user."""
    try:
        oid = ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user ID")

    user = await db["users"].find_one({"_id": oid})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Notify the target that their profile was viewed (fire-and-forget)
    if user_id != current_user_id:
        try:
            await emit_profile_viewed(user_id, viewer_user_id=current_user_id)
        except Exception:
            pass

    return {
        "id":             str(user["_id"]),
        "username":       user.get("username"),
        "anonymous_name": user.get("anonymous_name"),
        "interests":      user.get("interests", []),
    }

class DeleteAccountRequest(BaseModel):
    password: str


@router.delete("/me")
async def delete_my_account(
    data: DeleteAccountRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Permanently erase the caller's account and everything they posted."""
    from app.api.v1.auth import verify_password

    try:
        oid = ObjectId(current_user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user.")
    user = await db["users"].find_one({"_id": oid}, {"password": 1, "has_password": 1, "is_admin": 1})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("has_password", True):
        if not verify_password(data.password, user.get("password", "")):
            raise HTTPException(status_code=400, detail="Wrong password.")
    elif data.password.strip().upper() != "DELETE":
        # Google-only account: no password exists, so the user types DELETE instead.
        raise HTTPException(status_code=400, detail="Type DELETE to confirm.")

    uid = current_user_id
    await db["drops"].delete_many({"sender_id": uid})
    await db["drop_threads"].delete_many({"user_id": uid})
    await db["saved_drops"].delete_many({"user_id": uid})
    await db["user_affinities"].delete_many({"user_id": uid})
    await db["drop_views"].delete_many({"user_id": uid})
    await db["feed_ab"].delete_many({"v": uid})
    await db["drop_unlocks"].delete_many({"$or": [{"user_id": uid}, {"unlocker_id": uid}]})
    await db["drop_connections"].delete_many({"$or": [{"user_id": uid}, {"sender_id": uid}]})
    await db["support_messages"].delete_many({"user_id": uid})
    await db["refund_requests"].delete_many({"user_id": uid})
    await db["push_tokens"].delete_many({"user_id": uid})
    await db["web_push_subscriptions"].delete_many({"user_id": uid})
    await db["users"].delete_one({"_id": oid})
    return {"deleted": True}
