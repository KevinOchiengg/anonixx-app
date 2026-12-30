"""Knocks: every knock waits on the owner's list. The Link Up fee is held when it's sent; Let in keeps
it and opens the chat, while Decline, Cancel, no answer within REQUEST_EXPIRY_DAYS, or the post being
deleted give it back. After a Let in, the fee is still refunded if the owner never writes within
REFUND_AFTER (refund_silent_knocks, run by the hourly cleanup worker). Mutual knocks connect free."""

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.database import get_database
from app.dependencies import get_current_user_id
from app.utils.coin_service import debit_coins, credit_coins
from app.utils import activity, taste
from app.api.v1.drops import _ensure_aware, send_push_notification, AGE_GATE_DETAIL
from app.utils.contact_filter import contains_contact_info, CONTACT_INFO_ERROR
from app.utils.moderation import violates_policy, MODERATION_ERROR
from app.api.v1.chat_profile import door_rule_of, gallery_for, is_blocked_between, room_theme_of

# Unanswered knocks expire on their own after this many days.
REQUEST_EXPIRY_DAYS = 7
# A paid knock is refunded if the poster hasn't written in the chat by then.
REFUND_AFTER = timedelta(days=7)
REFUND_AFTER_LABEL = "7 days"
from app.websockets.unlock_requests import (
    emit_unlock_request_received,
    emit_unlock_request_accepted,
    emit_unlock_request_declined,
    emit_unlock_request_cancelled,
)

router = APIRouter(prefix="/unlock-requests", tags=["Unlock Requests"])

PUBLIC_GENDERS = {"male", "female", "nonbinary"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


MAX_REQUEST_VIDEO_SECONDS = 30   # a quick clue, not a full drop-style upload

# A link up is a pitch, not just a button: one line plus quick-intent chips, shown
# to the poster before they accept (the sender's own Room goes along as their clue).
MAX_PITCH_CHARS = 120
MIN_PITCH_CHARS = 3
MAX_PEEK_ITEMS = 3
MIN_VOICE_SECONDS, MAX_VOICE_SECONDS = 2, 16    # "5 to 15 seconds", with some slack
# What the host sees until they decide; cleared on decline / cancel / expiry so a
# Knock's photos, video and voice don't stay with someone who said no.
CLUE_CLEARED = {"media_url": None, "media_type": None, "media_duration": None,
                "peek": [], "voice_url": None, "voice_duration": None}
DOOR_COPY = {
    "line": "This Room asks for a line about yourself.",
    "line_peek": "This Room asks for a line and a peek: something from your Room, a photo or video, or a voice note.",
    "voice": "This Room asks for a short voice note.",
}
INTENT_CHIPS = {"free-tonight", "can-host", "can-pick-up", "drinks-first", "just-talk", "nearby"}

class CreateUnlockRequestBody(BaseModel):
    target_type: str            # "drop", or "user": a knock on someone who has no drop to knock on
    target_id: str
    payment_method: str = "coins"
    # Optional photo/video so the owner has an idea who's knocking.
    media_url: Optional[str] = None
    media_type: Optional[str] = None       # "image" | "video"
    media_duration: Optional[float] = None  # seconds, video only
    pitch: Optional[str] = None             # one line the poster reads before accepting
    intents: Optional[List[str]] = None     # from INTENT_CHIPS
    # A peek: up to 3 items from the knocker's OWN Room gallery, shown to this host
    # only (even if their gallery is otherwise private). By media_url.
    peek_urls: Optional[List[str]] = None
    voice_url: Optional[str] = None         # a 5-15s voice note, uploaded first like media
    voice_duration: Optional[float] = None
    # Sent from the poster's profile/Room rather than the post itself — the only
    # way to link up on a regular confession, which has no Link up button.
    via_profile: bool = False
    ask: bool = False   # ignored: every knock now waits on the owner's list (kept for older app builds)


class AcceptAllBody(BaseModel):
    target_type: str
    target_id: str


# ==================== HELPERS ====================

async def _resolve_target(target_type: str, target_id: str, db) -> dict:
    """{doc, owner_id, target_expires_at, confession_snippet}. target_expires_at is None if it never expires."""
    if target_type == "user":
        user = await db["users"].find_one({"_id": ObjectId(target_id)}, {"anonymous_name": 1}) if ObjectId.is_valid(target_id) else None
        if not user:
            raise HTTPException(status_code=404, detail="Room not found.")
        return {
            "doc": {"_id": user["_id"], "kind": "person", "sender_id": target_id, "confession": "",
                    "sender_anonymous_name": user.get("anonymous_name") or "Anonymous"},
            "owner_id": target_id, "target_expires_at": None, "confession_snippet": "",
        }
    if target_type != "drop":
        raise HTTPException(status_code=400, detail="target_type must be 'drop' or 'user'.")

    try:
        doc = await db["drops"].find_one({"_id": ObjectId(target_id)})
    except Exception:
        doc = None
    if not doc:
        raise HTTPException(status_code=404, detail="Drop not found.")
    exp = doc.get("expires_at")
    return {
        "doc": doc,
        "owner_id": doc["sender_id"],
        "target_expires_at": _ensure_aware(exp) if exp else None,
        "confession_snippet": (doc.get("confession") or "")[:140],
    }


async def _create_connection_for_target(target_type: str, target_id: str, target_doc: dict, requester_id: str, db) -> str:
    from app.api.v1.drops import _create_drop_connection
    return await _create_drop_connection(target_id, target_doc, requester_id, db)


async def _charge_and_complete(req: dict, target_doc: dict, db) -> str:
    """Charge and connect for an accepted knock. Raises ValueError if coins are short (knock goes back to pending)."""
    target_type  = req["target_type"]
    target_id    = req["target_id"]
    requester_id = req["requester_id"]

    from app.api.v1.drops import (
        ORIGIN_AUTHOR_UNLOCK_COST, _complete_unlock, unlock_cost_for,
    )

    # Origin-author discount, mirroring unlock_drop_coins — if this drop
    # was inspired by a post the requester themself wrote, they pay less.
    is_origin_author = False
    origin_post_id = target_doc.get("inspired_by_post_id")
    if origin_post_id:
        try:
            origin_post = await db["posts"].find_one({"_id": ObjectId(origin_post_id)})
            if origin_post and origin_post.get("user_id") == requester_id:
                is_origin_author = True
        except Exception:
            pass
    held = req.get("held") or 0
    cost = held or (
        ORIGIN_AUTHOR_UNLOCK_COST if is_origin_author
        else await unlock_cost_for(requester_id, db)
    )

    if cost > 0 and not held:
        await debit_coins(
            db=db, user_id=requester_id, amount=cost, reason="drop_reveal",
            description=(
                "Unlocked a drop inspired by your confession" if is_origin_author
                else "Unlocked a drop confession"
            ),
            meta={"drop_id": target_id, "origin_author": is_origin_author},
        )
    unlock_method = "origin_author_discounted" if is_origin_author else "coins"
    await _complete_unlock(target_id, requester_id, target_doc, unlock_method, db, coin_equivalent=cost)

    return await _create_connection_for_target(target_type, target_id, target_doc, requester_id, db)


async def _accept_one(request_oid: ObjectId, owner_id: str, db) -> dict:
    """Claim, charge and complete one pending knock atomically.
    Returns {error: None, connection_id} or {error: "not_found"|"payment_failed", reason?}."""
    claimed = await db["drop_unlock_requests"].find_one_and_update(
        {"_id": request_oid, "owner_id": owner_id, "status": "pending", "expires_at": {"$gt": now_utc()}},
        {"$set": {"status": "accepting"}},
        return_document=True,
    )
    if not claimed:
        return {"error": "not_found"}
    if await is_blocked_between(db, owner_id, claimed["requester_id"]):
        await db["drop_unlock_requests"].update_one(
            {"_id": request_oid}, {"$set": {"status": "declined", "responded_at": now_utc(), **CLUE_CLEARED}},
        )
        return {"error": "not_found"}

    try:
        target = await _resolve_target(claimed["target_type"], claimed["target_id"], db)
        connection_id = await _charge_and_complete(claimed, target["doc"], db)
    except ValueError as e:
        await db["drop_unlock_requests"].update_one(
            {"_id": request_oid}, {"$set": {"status": "pending"}},
        )
        short = "insufficient" in str(e).lower()
        if short:
            # Tell the visitor once an hour at most; nothing was charged and the knock stays.
            nudged = await db["drop_unlock_requests"].find_one_and_update(
                {"_id": request_oid, "$or": [{"payment_nudged_at": None}, {"payment_nudged_at": {"$lt": now_utc() - timedelta(hours=1)}}]},
                {"$set": {"payment_nudged_at": now_utc()}},
            )
            if nudged:
                await activity.record(db, claimed["requester_id"], "linkup_short", actor_id=owner_id, url="/coins")
                await send_push_notification(
                    claimed["requester_id"], "They want to let you in 🔥",
                    "Your wallet is short, so nothing was charged. Top up and they can let you in.", db,
                    data={"type": "linkup_payment_short", "url": "/coins"},
                )
        return {"error": "payment_failed", "reason": (
            "They don't have enough coins right now, so nothing was charged. Their knock stays here and we've let them know."
            if short else (str(e) or "Not enough coins."))}
    except Exception:
        await db["drop_unlock_requests"].update_one(
            {"_id": request_oid}, {"$set": {"status": "pending"}},
        )
        return {"error": "payment_failed", "reason": "Something went wrong completing this unlock."}

    held = claimed.get("held") or 0
    await db["drop_unlock_requests"].update_one(
        {"_id": request_oid},
        {"$set": {
            "status": "accepted", "responded_at": now_utc(), "connection_id": connection_id,
            **({"paid_in": True, "cost": held, "refunded": False, "refund_due_at": now_utc() + REFUND_AFTER} if held else {}),
        }},
    )
    await emit_unlock_request_accepted(claimed["requester_id"], {
        "request_id": str(request_oid), "connection_id": connection_id,
    })
    await activity.record(db, claimed["requester_id"], "linkup_accepted", actor_id=owner_id,
                          url=f"/room/{owner_id}")
    await send_push_notification(
        claimed["requester_id"], "Accepted 🔥", "They accepted your knock. The chat is open, say something.", db,
        # Lands on the owner's Room so the visitor gets the "You're inside" moment first.
        data={"type": "linkup_accepted", "connection_id": connection_id, "room_user_id": owner_id,
              "url": f"/room/{owner_id}"},
    )
    return {"error": None, "connection_id": connection_id}


# ==================== ENDPOINTS ====================

@router.post("", status_code=201)
async def create_unlock_request(
    data: CreateUnlockRequestBody,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    if data.payment_method != "coins":
        # Only coins for now; card/M-Pesa charges on accept aren't supported.
        raise HTTPException(status_code=501, detail="Only coin unlocks are supported right now.")

    if data.media_url:
        if data.media_type not in ("image", "video"):
            raise HTTPException(status_code=400, detail="media_type must be 'image' or 'video'.")
        if data.media_type == "video" and (data.media_duration or 0) > MAX_REQUEST_VIDEO_SECONDS:
            raise HTTPException(
                status_code=400,
                detail=f"Video clue must be {MAX_REQUEST_VIDEO_SECONDS}s or shorter.",
            )

    pitch = (data.pitch or "").strip()[:MAX_PITCH_CHARS] or None
    if pitch and contains_contact_info(pitch):
        raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
    if pitch and violates_policy(pitch):
        raise HTTPException(status_code=400, detail=MODERATION_ERROR)
    intents = [i for i in dict.fromkeys(data.intents or []) if i in INTENT_CHIPS][:4]
    if data.voice_url and not (MIN_VOICE_SECONDS <= (data.voice_duration or 0) <= MAX_VOICE_SECONDS):
        raise HTTPException(status_code=400, detail="Voice notes on a Knock are 5 to 15 seconds.")

    requester = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if requester and not requester.get("age_verified") and not requester.get("is_admin"):
        raise HTTPException(status_code=403, detail=AGE_GATE_DETAIL)

    target = await _resolve_target(data.target_type, data.target_id, db)
    doc, owner_id, target_expires_at, snippet = (
        target["doc"], target["owner_id"], target["target_expires_at"],
        target["confession_snippet"],
    )

    if owner_id == current_user_id:
        raise HTTPException(status_code=400, detail="That's your own Room.")
    if await is_blocked_between(db, owner_id, current_user_id):
        raise HTTPException(status_code=404, detail="Room not found.")
    owner_room = await db["chat_profiles"].find_one({"user_id": owner_id}, {"knocks_open": 1, "knocks_paused_until": 1, "door_rule": 1}) or {}
    from app.api.v1.chat_profile import knocks_open_of, takes_person_knocks
    if not knocks_open_of(owner_room) or (data.target_type == "user" and not await takes_person_knocks(db, owner_id)):
        raise HTTPException(status_code=403, detail="This Room isn't taking knocks right now.")

    # The peek: only pieces of the knocker's own Room.
    peek = []
    if data.peek_urls:
        mine = await db["chat_profiles"].find_one({"user_id": current_user_id}, {"gallery": 1}) or {}
        by_url = {g.get("media_url"): g for g in mine.get("gallery", []) if g.get("media_url")}
        for url in list(dict.fromkeys(data.peek_urls))[:MAX_PEEK_ITEMS]:
            g = by_url.get(url)
            if not g:
                raise HTTPException(status_code=400, detail="A peek can only show things from your own Room.")
            peek.append({"media_url": url, "media_type": g.get("media_type") or "image"})

    # One tap in: the door rule no longer blocks a knock (a line or peek still goes along if given).
    rule = door_rule_of(owner_room)
    if doc.get("is_admin_drop"):
        raise HTTPException(status_code=400, detail="This drop can't be unlocked.")
    if doc.get("kind") == "confession" and not data.via_profile:
        raise HTTPException(status_code=400, detail="This is a regular confession. Knock from their Room instead.")
    # None = never expires (un-unlocked drop, or a plain feed post).
    if target_expires_at is not None and target_expires_at < now_utc():
        raise HTTPException(status_code=400, detail="This confession has expired.")
    if doc.get("live_until") and _ensure_aware(doc["live_until"]) < now_utc():
        raise HTTPException(status_code=400, detail="This post has ended. Catch them on their next one.")

    # The request's own window, independent of the confession's lifetime.
    expires_at = now_utc() + timedelta(days=REQUEST_EXPIRY_DAYS)

    existing_unlock = await db["drop_unlocks"].find_one(
        {"drop_id": data.target_id, "unlocker_id": current_user_id}, sort=[("created_at", -1)],
    )
    # Someone the owner removed has to Knock again, so their old unlock
    # doesn't count as an open door.
    removed = existing_unlock and existing_unlock.get("connection_id") and await db["drop_connections"].count_documents(
        {"_id": ObjectId(existing_unlock["connection_id"]), "removed_at": {"$ne": None}},
    )
    if existing_unlock and not removed:
        connection_id = existing_unlock.get("connection_id") or await _create_connection_for_target(
            data.target_type, data.target_id, doc, current_user_id, db,
        )
        return {"already_unlocked": True, "connection_id": connection_id}

    link = await person_link(db, current_user_id, owner_id)
    if link.get("connection_id"):
        return {"already_unlocked": True, "connection_id": link["connection_id"]}
    if link.get("pending_id"):
        return {"status": "pending", "request_id": link["pending_id"], "already": True}
    if link.get("wait_until"):
        days = max(1, -(-int((link["wait_until"] - now_utc()).total_seconds()) // 86400))
        raise HTTPException(status_code=409, detail={
            "code": "linked_recently", "message": f"You linked up recently. Try again in {days} day{'s' if days > 1 else ''}.",
        })

    requester_name = requester.get("anonymous_name", "Anonymous") if requester else "Anonymous"

    # Mutual link up: they already knocked on you. Connect both of you now, free.
    mutual = await _try_mutual(data, doc, owner_id, current_user_id, requester_name, pitch, intents, db)
    if mutual:
        return mutual

    return await _ask(data, doc, owner_id, current_user_id, requester, requester_name, snippet, pitch, intents, peek, rule, db)


LINK_GAP = timedelta(days=7)


async def person_link(db, viewer_id: str, other_id: str) -> dict:
    """Once per person per 7 days: an open chat, a knock still waiting, or a recent link that ended."""
    pair = {"$or": [{"sender_id": other_id, "unlocker_id": viewer_id}, {"sender_id": viewer_id, "unlocker_id": other_id}]}
    open_chat = await db["drop_connections"].find_one({**pair, "removed_at": None}, {"_id": 1}, sort=[("created_at", -1)])
    if open_chat:
        return {"connection_id": str(open_chat["_id"])}
    since = now_utc() - LINK_GAP
    waiting = await db["drop_unlock_requests"].find_one(
        {"requester_id": viewer_id, "owner_id": other_id, "status": "pending", "expires_at": {"$gt": now_utc()}}, {"_id": 1},
    )
    if waiting:
        return {"pending_id": str(waiting["_id"])}
    ended = await db["drop_connections"].find_one({**pair, "created_at": {"$gte": since}}, {"created_at": 1}, sort=[("created_at", -1)])
    if ended:
        return {"wait_until": _ensure_aware(ended["created_at"]) + LINK_GAP}
    return {}


async def _ask(data, doc, owner_id, requester_id, requester, requester_name, snippet, pitch, intents, peek, rule, db) -> dict:
    """A knock that waits on the owner's list. The fee is held now and given back unless they let you in."""
    from app.api.v1.drops import unlock_cost_for
    cost = await unlock_cost_for(requester_id, db)
    if cost > (requester or {}).get("coin_balance", 0):
        raise HTTPException(status_code=402, detail={
            "code": "coins_short", "cost": cost, "balance": (requester or {}).get("coin_balance", 0),
            "message": f"Link Up is {cost} coins. Top up to send it.",
        })
    waiting = await db["drop_unlock_requests"].find_one(
        {"target_id": data.target_id, "requester_id": requester_id, "status": "pending", "expires_at": {"$gt": now_utc()}},
        {"_id": 1},
    )
    if waiting:
        return {"status": "pending", "request_id": str(waiting["_id"]), "already": True, "cost": cost}
    if cost > 0:
        try:
            await debit_coins(
                db=db, user_id=requester_id, amount=cost, reason="linkup_hold",
                description="Knock sent: held until they answer", meta={"drop_id": data.target_id},
            )
        except ValueError:
            raise HTTPException(status_code=402, detail={
                "code": "coins_short", "cost": cost, "balance": (requester or {}).get("coin_balance", 0),
                "message": f"Link Up is {cost} coins. Top up to send it.",
            })
    now = now_utc()
    req_doc = {
        "_id": ObjectId(), "target_type": data.target_type, "target_id": data.target_id,
        "owner_id": owner_id, "requester_id": requester_id, "requester_anonymous_name": requester_name,
        "confession_snippet": snippet, "payment_method": "coins",
        "media_url": data.media_url, "media_type": data.media_type, "media_duration": data.media_duration,
        "pitch": pitch, "intents": intents, "peek": peek, "voice_url": data.voice_url,
        "voice_duration": data.voice_duration if data.voice_url else None, "door_rule": rule,
        "status": "pending", "connection_id": None, "created_at": now, "responded_at": None,
        "expires_at": now + timedelta(days=REQUEST_EXPIRY_DAYS), "held": cost,
    }
    try:
        await db["drop_unlock_requests"].insert_one(req_doc)
    except DuplicateKeyError:
        # The same knock landed twice at once: keep the first and give this one's coins back.
        if cost > 0:
            await credit_coins(
                db=db, user_id=requester_id, amount=cost, reason="linkup_refund",
                description="Knock refunded: it was already sent", meta={"drop_id": data.target_id},
            )
        return {"status": "pending", "already": True, "cost": cost}
    request_id = str(req_doc["_id"])
    await emit_unlock_request_received(owner_id, {"request_id": request_id, "requester_anonymous_name": requester_name})
    await activity.record(db, owner_id, "linkup_request", actor_id=requester_id, text=pitch, url="/inbox")
    await send_push_notification(
        owner_id, f"{requester_name} wants to link up 🔥", "Accept or decline. Your call.", db,
        data={"type": "linkup_request", "request_id": request_id, "url": "/inbox"},
        category="linkup_request", kind="knock",
    )
    return {"status": "pending", "request_id": request_id, "cost": cost, "held": cost}


async def release_hold(db, request_oid, why: str, any_status: bool = False) -> int:
    """Give back the fee held on a knock that didn't get in. Returns the coins returned (0 if none).
    Safe to call more than once; only a closed knock is released unless `any_status`."""
    match = {"_id": request_oid, "held": {"$gt": 0}, "hold_released": {"$ne": True}}
    if not any_status:
        match["status"] = {"$in": ["declined", "cancelled", "expired"]}
    r = await db["drop_unlock_requests"].find_one_and_update(
        match, {"$set": {"hold_released": True, "hold_released_at": now_utc()}},
    )
    if not r:
        return 0
    await credit_coins(
        db=db, user_id=r["requester_id"], amount=r["held"], reason="linkup_refund",
        description=f"Knock refunded: {why}", meta={"request_id": str(r["_id"])},
    )
    return r["held"]


async def _expire_unanswered(db, limit: int = 200, drop_ids: Optional[list] = None) -> int:
    """Close knocks nobody answered in time (or whose post is gone) and return their held coins."""
    now = now_utc()
    closing = {"status": "pending", "target_id": {"$in": drop_ids}} if drop_ids is not None else {"status": "pending", "expires_at": {"$lte": now}}
    async for r in db["drop_unlock_requests"].find(closing, {"_id": 1}).limit(5000 if drop_ids is not None else limit):
        await db["drop_unlock_requests"].update_one(
            {"_id": r["_id"], "status": "pending"},
            {"$set": {"status": "cancelled" if drop_ids is not None else "expired", "responded_at": now, **CLUE_CLEARED}},
        )
    done = 0
    stuck = {"held": {"$gt": 0}, "hold_released": {"$ne": True}, "status": {"$in": ["declined", "cancelled", "expired"]}}
    async for r in db["drop_unlock_requests"].find(stuck, {"_id": 1, "requester_id": 1}).limit(limit):
        coins = await release_hold(db, r["_id"], "no answer")
        if coins:
            done += 1
            await activity.record(db, r["requester_id"], "coins", title="Your coins are back",
                                  text=f"Your knock wasn't answered, so your {coins} coins were returned.", url="/coins", coins=coins)
            await send_push_notification(
                r["requester_id"], "Your coins are back",
                f"Your knock wasn't answered, so your {coins} coins were returned.", db,
                data={"type": "linkup_refund", "url": "/coins"},
            )
    return done


async def refund_silent_knocks(db, limit: int = 200, drop_ids: Optional[list] = None) -> int:
    """Give the coins back on paid knocks where the poster never wrote in the chat: once the
    REFUND_AFTER has passed, or straight away for `drop_ids` (hookup posts being deleted at 7 days)."""
    now = now_utc()
    done = await _expire_unanswered(db, limit, drop_ids)
    match = (
        {"paid_in": True, "refunded": False, "target_id": {"$in": drop_ids}, "refund_due_at": {"$ne": None}}
        if drop_ids is not None
        else {"paid_in": True, "refunded": False, "refund_due_at": {"$ne": None, "$lte": now}}
    )
    rows = await db["drop_unlock_requests"].find(match).limit(limit if drop_ids is None else 5000).to_list(None)
    for r in rows:
        replied = await db["drop_messages"].count_documents(
            {"connection_id": r.get("connection_id"), "sender_id": r["owner_id"]}, limit=1,
        )
        if replied:
            await db["drop_unlock_requests"].update_one({"_id": r["_id"]}, {"$set": {"refund_due_at": None}})
            continue
        claimed = await db["drop_unlock_requests"].find_one_and_update(
            {"_id": r["_id"], "refunded": False}, {"$set": {"refunded": True, "refunded_at": now}},
        )
        if not claimed or not r.get("cost"):
            continue
        await credit_coins(
            db=db, user_id=r["requester_id"], amount=r["cost"], reason="linkup_refund",
            description=f"Link Up refunded: no reply in {REFUND_AFTER_LABEL}", meta={"request_id": str(r["_id"])},
        )
        await send_push_notification(
            r["requester_id"], "Your coins are back",
            f"They didn't reply in {REFUND_AFTER_LABEL}, so your {r['cost']} coins were returned.", db,
            data={"type": "linkup_refund", "url": "/coins"},
        )
        done += 1
    return done


async def _try_mutual(data, doc, owner_id, requester_id, requester_name, pitch, intents, db) -> Optional[dict]:
    """Both sides knocked on each other: connect them free (no coins, no reward)."""
    reverse = await db["drop_unlock_requests"].find_one_and_update(
        {"owner_id": requester_id, "requester_id": owner_id, "status": "pending", "expires_at": {"$gt": now_utc()}},
        {"$set": {"status": "accepting"}},
        return_document=True,
    )
    if not reverse:
        return None
    try:
        connection_id = await _complete_free(data.target_id, requester_id, doc, db)
    except Exception:
        await db["drop_unlock_requests"].update_one({"_id": reverse["_id"]}, {"$set": {"status": "pending"}})
        return None
    now = now_utc()
    await db["drop_unlock_requests"].update_one(
        {"_id": reverse["_id"]},
        {"$set": {"status": "accepted", "responded_at": now, "connection_id": connection_id, "mutual": True}},
    )
    await release_hold(db, reverse["_id"], "it was mutual, so it's free", any_status=True)
    mine = {
        "_id": ObjectId(), "target_type": data.target_type, "target_id": data.target_id,
        "owner_id": owner_id, "requester_id": requester_id, "requester_anonymous_name": requester_name,
        "confession_snippet": (doc.get("confession") or "")[:140], "payment_method": "mutual",
        "media_url": data.media_url, "media_type": data.media_type, "media_duration": data.media_duration,
        "pitch": pitch, "intents": intents, "status": "accepted", "mutual": True,
        "connection_id": connection_id, "created_at": now, "responded_at": now,
        "expires_at": now + timedelta(days=REQUEST_EXPIRY_DAYS),
    }
    await db["drop_unlock_requests"].insert_one(mine)
    for uid, rid in ((requester_id, mine["_id"]), (owner_id, reverse["_id"])):
        await emit_unlock_request_accepted(uid, {"request_id": str(rid), "connection_id": connection_id, "mutual": True})
        await activity.record(db, uid, "linkup_mutual", actor_id=owner_id if uid == requester_id else requester_id,
                              url=f"/chat/{connection_id}")
        await send_push_notification(
            uid, "It's mutual 🔥", "You both knocked. You're inside each other's Room, say something.", db,
            data={"type": "linkup_mutual", "connection_id": connection_id, "url": f"/chat/{connection_id}"},
        )
    return {"mutual": True, "connection_id": connection_id, "status": "accepted"}


async def _complete_free(target_id: str, requester_id: str, doc: dict, db) -> str:
    """The unlock bookkeeping without a charge or a poster reward."""
    from app.api.v1.drops import grace_days_for
    await db["drop_unlocks"].insert_one({
        "_id": ObjectId(), "drop_id": target_id, "unlocker_id": requester_id, "sender_id": doc["sender_id"],
        "method": "mutual", "amount": 0, "sender_anonymous_name": doc.get("sender_anonymous_name"),
        "created_at": now_utc(),
    })
    await db["drops"].update_one({"_id": ObjectId(target_id)}, {"$inc": {"unlock_count": 1}})
    if doc.get("kind") != "confession":   # see _complete_unlock — confessions don't expire on link up
        grace_days = await grace_days_for(doc["sender_id"], db)
        await db["drops"].update_one(
            {"_id": ObjectId(target_id), "expires_at": None},
            {"$set": {"expires_at": now_utc() + timedelta(days=grace_days)}},
        )
    return await _create_connection_for_target("drop", target_id, doc, requester_id, db)


async def count_pending_incoming(db, user_id: str) -> int:
    return await db["drop_unlock_requests"].count_documents({
        "owner_id": user_id, "status": "pending",
    })


async def _signals(db, host_id: str, requester_ids: set) -> dict:
    """Hard-to-fake clues about a knocker: account age, verified, let-in rate, posts,
    confirmed deception, and mutual likes with the host."""
    out: dict = {}
    ids = [rid for rid in requester_ids if ObjectId.is_valid(rid)]
    if not ids:
        return out
    now = now_utc()
    users = {str(u["_id"]): u async for u in db["users"].find(
        {"_id": {"$in": [ObjectId(i) for i in ids]}}, {"created_at": 1, "is_verified": 1, "deception_strikes": 1},
    )}
    decided = {}
    async for row in db["drop_unlock_requests"].aggregate([
        {"$match": {"requester_id": {"$in": ids}, "status": {"$in": ["accepted", "declined"]}, "mutual": {"$ne": True}}},
        {"$group": {"_id": {"r": "$requester_id", "s": "$status"}, "n": {"$sum": 1}}},
    ]):
        decided.setdefault(row["_id"]["r"], {})[row["_id"]["s"]] = row["n"]
    drops = {row["_id"]: row["n"] async for row in db["drops"].aggregate([
        {"$match": {"sender_id": {"$in": ids}, "is_admin_drop": {"$ne": True}}},
        {"$group": {"_id": "$sender_id", "n": {"$sum": 1}}},
    ])}
    for rid in ids:
        u = users.get(rid, {})
        d = decided.get(rid, {})
        created = u.get("created_at")
        age = (now - (created if created.tzinfo else created.replace(tzinfo=timezone.utc))).days if created else None
        they_like_me = await db["drops"].count_documents({"sender_id": host_id, "liked_by": rid}, limit=1)
        i_like_them = await db["drops"].count_documents({"sender_id": rid, "liked_by": host_id}, limit=1)
        out[rid] = {
            "account_age_days": age,
            "verified": bool(u.get("is_verified")),
            "let_in": d.get("accepted", 0),
            "knocks_decided": d.get("accepted", 0) + d.get("declined", 0),
            "drops": drops.get(rid, 0),
            "deception_strikes": u.get("deception_strikes", 0),
            "likes_you": bool(they_like_me),
            "you_like_them": bool(i_like_them),
        }
    return out


@router.get("/door/{target_id}")
async def door_for(
    target_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """What the Knock screen needs before sending: the host's door rule, and the
    knocker's own Room pieces they can choose as a peek."""
    target = await _resolve_target("drop", target_id, db)
    owner_room = await db["chat_profiles"].find_one({"user_id": target["owner_id"]}, {"door_rule": 1}) or {}
    mine = await db["chat_profiles"].find_one({"user_id": current_user_id}, {"gallery": 1}) or {}
    rule = door_rule_of(owner_room)
    return {
        "door_rule": rule,
        "door_copy": DOOR_COPY[rule],
        "min_pitch": MIN_PITCH_CHARS,
        "voice_seconds": [MIN_VOICE_SECONDS, MAX_VOICE_SECONDS - 1],
        "my_room": [{"media_url": g.get("media_url"), "media_type": g.get("media_type") or "image"}
                    for g in mine.get("gallery", []) if g.get("media_url")],
    }


@router.get("/incoming")
async def list_incoming_requests(
    target_type: Optional[str] = Query(None),
    target_id: Optional[str] = Query(None),
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The owner's knock inbox, optionally for one confession (target_type + target_id)."""
    query = {"owner_id": current_user_id, "status": "pending"}
    if target_type and target_id:
        query["target_type"] = target_type
        query["target_id"] = target_id

    rows = await db["drop_unlock_requests"].find(query).sort([("target_id", 1), ("created_at", 1)]).to_list(length=None)

    # Knocker avatars in one query, so the owner sees who's asking.
    requester_ids = {r["requester_id"] for r in rows if r.get("requester_id")}
    requester_avatars: dict[str, Optional[str]] = {}
    requester_genders: dict[str, Optional[str]] = {}
    requester_rooms: dict[str, dict] = {}
    if requester_ids:
        valid_oids = [ObjectId(rid) for rid in requester_ids if ObjectId.is_valid(rid)]
        async for u in db["users"].find({"_id": {"$in": valid_oids}}, {"avatar_url": 1, "gender": 1}):
            requester_avatars[str(u["_id"])] = u.get("avatar_url")
            requester_genders[str(u["_id"])] = u.get("gender") if u.get("gender") in PUBLIC_GENDERS else None
        # Their Room is their clue: gallery thumbnails right in the inbox row.
        async for cp in db["chat_profiles"].find(
            {"user_id": {"$in": list(requester_ids)}},
            {"user_id": 1, "gallery": 1, "background_pattern": 1, "profile_picture_url": 1,
             "gallery_visibility": 1, "room_theme": 1},
        ):
            # Only what the knocker shows through their own window.
            cp["gallery"] = gallery_for(cp, current_user_id, cp["user_id"], inside=False)
            requester_rooms[cp["user_id"]] = cp

    signals = await _signals(db, current_user_id, requester_ids)

    requests = []
    for r in rows:
        requests.append({
            "signals": signals.get(r.get("requester_id"), {}),
            "peek": r.get("peek") or [],
            "voice_url": r.get("voice_url"),
            "voice_duration": r.get("voice_duration"),
            "id": str(r["_id"]),
            "target_type": r["target_type"],
            "target_id": r["target_id"],
            "confession_snippet": r.get("confession_snippet", ""),
            "requester_id": r["requester_id"],
            "requester_anonymous_name": r.get("requester_anonymous_name", "Anonymous"),
            "requester_gender": requester_genders.get(r.get("requester_id")),
            "requester_avatar_url": (requester_rooms.get(r.get("requester_id"), {}).get("profile_picture_url")
                                     or requester_avatars.get(r.get("requester_id"))),
            "requester_gallery": [
                {"media_url": g.get("media_url"), "media_type": g.get("media_type")}
                for g in (requester_rooms.get(r.get("requester_id"), {}).get("gallery") or [])[:3]
            ],
            "requester_background": requester_rooms.get(r.get("requester_id"), {}).get("background_pattern"),
            "requester_theme": room_theme_of(requester_rooms.get(r.get("requester_id"), {})),
            "pitch": r.get("pitch"),
            "intents": r.get("intents") or [],
            "media_url": r.get("media_url"),
            "media_type": r.get("media_type"),
            "media_duration": r.get("media_duration"),
            "created_at": r["created_at"].isoformat(),
            "expires_at": r["expires_at"].isoformat(),
        })
    return {"requests": requests}


@router.get("/sent")
async def list_sent_requests(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The requester's own requests — lets the waiting screen recover state
    after an app restart or a missed socket event."""
    requests = []
    now = now_utc()
    rows = await db["drop_unlock_requests"].find({"requester_id": current_user_id}).sort("created_at", -1).limit(50).to_list(50)
    owner_ids = list({r["owner_id"] for r in rows if ObjectId.is_valid(r.get("owner_id", ""))})
    owners = {str(u["_id"]): u async for u in db["users"].find(
        {"_id": {"$in": [ObjectId(i) for i in owner_ids]}}, {"anonymous_name": 1, "avatar_url": 1, "gender": 1})}
    rooms = {c["user_id"]: c async for c in db["chat_profiles"].find(
        {"user_id": {"$in": owner_ids}}, {"user_id": 1, "profile_picture_url": 1})}
    for r in rows:
        status = r["status"]
        if status == "pending" and _ensure_aware(r["expires_at"]) <= now:
            status = "expired"
        owner = owners.get(r["owner_id"], {})
        requests.append({
            "id": str(r["_id"]),
            "target_type": r["target_type"],
            "target_id": r["target_id"],
            "owner_id": r["owner_id"],
            "owner_anonymous_name": owner.get("anonymous_name") or "Anonymous",
            "owner_avatar_url": rooms.get(r["owner_id"], {}).get("profile_picture_url") or owner.get("avatar_url"),
            "owner_gender": owner.get("gender") if owner.get("gender") in PUBLIC_GENDERS else None,
            "held": r.get("held") or 0,
            "confession_snippet": r.get("confession_snippet", ""),
            "status": status,
            "connection_id": r.get("connection_id"),
            "created_at": r["created_at"].isoformat(),
            "expires_at": r["expires_at"].isoformat(),
        })
    return {"requests": requests}


@router.get("/{request_id}/status")
async def get_request_status(
    request_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Knock status for the waiting screen (sockets are primary). Also expires stale knocks."""
    try:
        oid = ObjectId(request_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Request not found.")

    req = await db["drop_unlock_requests"].find_one({"_id": oid})
    if not req:
        raise HTTPException(status_code=404, detail="Request not found.")
    if req["requester_id"] != current_user_id:
        raise HTTPException(status_code=403, detail="Not your request.")

    if req["status"] == "pending" and _ensure_aware(req["expires_at"]) <= now_utc():
        flipped = await db["drop_unlock_requests"].find_one_and_update(
            {"_id": oid, "status": "pending"},
            {"$set": {"status": "expired", "responded_at": now_utc(), **CLUE_CLEARED}},
            return_document=True,
        )
        if flipped:
            req = flipped
            await release_hold(db, oid, "no answer")

    return {"status": req["status"], "connection_id": req.get("connection_id")}


@router.post("/{request_id}/accept")
async def accept_unlock_request(
    request_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(request_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Request not found.")

    result = await _accept_one(oid, current_user_id, db)
    if result["error"] == "not_found":
        raise HTTPException(status_code=404, detail="Request not found, already handled, or expired.")
    if result["error"] == "payment_failed":
        raise HTTPException(status_code=402, detail=result["reason"])
    return {"accepted": True, "connection_id": result["connection_id"]}


@router.post("/accept-all")
async def accept_all_unlock_requests(
    data: AcceptAllBody,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Let in everyone waiting on one confession. One failure doesn't stop the rest."""
    pending = []
    async for r in db["drop_unlock_requests"].find({
        "target_type": data.target_type, "target_id": data.target_id,
        "owner_id": current_user_id, "status": "pending",
    }):
        pending.append((r["_id"], r.get("requester_anonymous_name", "Anonymous")))

    accepted_count = 0
    failed = []
    for oid, requester_name in pending:
        result = await _accept_one(oid, current_user_id, db)
        if result["error"]:
            failed.append({
                "request_id": str(oid),
                "requester_anonymous_name": requester_name,
                "reason": result.get("reason", "Could not accept."),
            })
        else:
            accepted_count += 1

    return {"accepted_count": accepted_count, "failed": failed}


@router.post("/{request_id}/decline")
async def decline_unlock_request(
    request_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(request_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Request not found.")

    req = await db["drop_unlock_requests"].find_one_and_update(
        {"_id": oid, "owner_id": current_user_id, "status": "pending"},
        {"$set": {"status": "declined", "responded_at": now_utc(), **CLUE_CLEARED}},
        return_document=True,
    )
    if not req:
        raise HTTPException(status_code=404, detail="Request not found or already handled.")

    back = await release_hold(db, oid, "they passed")
    note = f"Your {back} coins are back. You can knock again later." if back else "No coins were charged. You can knock again later."
    await emit_unlock_request_declined(req["requester_id"], {"request_id": request_id})
    await activity.record(db, req["requester_id"], "linkup_declined", title="Not this time", text=note)
    await send_push_notification(req["requester_id"], "Not this time", note, db)
    return {"declined": True}


@router.post("/{request_id}/cancel")
async def cancel_unlock_request(
    request_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(request_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Request not found.")

    req = await db["drop_unlock_requests"].find_one_and_update(
        {"_id": oid, "requester_id": current_user_id, "status": "pending"},
        {"$set": {"status": "cancelled", "responded_at": now_utc(), **CLUE_CLEARED}},
        return_document=True,
    )
    if not req:
        raise HTTPException(status_code=404, detail="Request not found or already handled.")

    back = await release_hold(db, oid, "you took it back")
    await emit_unlock_request_cancelled(req["owner_id"], {"request_id": request_id})
    return {"cancelled": True, "refunded": back}
