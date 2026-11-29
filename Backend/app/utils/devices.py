"""The devices each account signs in from, hashed, so a referral from the inviter's own device
isn't paid. Only the X-Device-Id the app and website send; IPs aren't used (friends share Wi-Fi)."""
from datetime import datetime, timezone

from fastapi import Request

from app.utils.fingerprint import fingerprint_hash


def device_hash(request: Request):
    device = request.headers.get("X-Device-Id") or ""
    return fingerprint_hash(device) if device else None


async def remember_device(db, request: Request, user_id: str) -> None:
    h = device_hash(request)
    if not h:
        return
    try:
        await db["user_devices"].update_one(
            {"user_id": user_id, "device_hash": h},
            {"$set": {"last_seen": datetime.now(timezone.utc)}},
            upsert=True,
        )
    except Exception:
        pass


async def shares_device(db, user_a: str, user_b: str) -> bool:
    """True when the two accounts have used the same device."""
    mine = await db["user_devices"].distinct("device_hash", {"user_id": user_a})
    if not mine:
        return False
    return bool(await db["user_devices"].find_one({"user_id": user_b, "device_hash": {"$in": mine}}, {"_id": 1}))
