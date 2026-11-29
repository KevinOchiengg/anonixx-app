"""Referrals: get your code, apply a code at signup, credit both sides when onboarding ends."""
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from datetime import datetime, timezone
import random
import string
from bson import ObjectId

from app.database import get_database
from app.dependencies import get_current_user_id
from app.utils.coin_service import credit_coins
from app.utils.devices import remember_device, shares_device

router = APIRouter(prefix="/referrals", tags=["referrals"])

# ─── Constants ────────────────────────────────────────────────────────────────

REFERRER_REWARD  = 3     # Coins credited to the person who referred; the invited friend gets none
MONTHLY_REF_CAP  = 20    # Max referral credits per month


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _generate_code(length: int = 8) -> str:
    """8-char uppercase alphanumeric, e.g. ANX7K2MQ"""
    chars = string.ascii_uppercase + string.digits
    return "ANX" + "".join(random.choices(chars, k=length - 3))


# ─── Models ───────────────────────────────────────────────────────────────────

class ApplyReferralRequest(BaseModel):
    code: str


# ─── Endpoints ────────────────────────────────────────────────────────────────

@router.get("/my-code")
async def get_my_referral_code(
    request:         Request,
    current_user_id: str = Depends(get_current_user_id),
    db               = Depends(get_database),
):
    await remember_device(db, request, current_user_id)   # the device sharing the invite link
    user = await db.users.find_one(
        {"_id": ObjectId(current_user_id)},
        {"referral_code": 1, "username": 1, "anonymous_name": 1},
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    code = user.get("referral_code")

    # Generate and persist if not yet set
    if not code:
        while True:
            code = _generate_code()
            clash = await db.users.find_one({"referral_code": code})
            if not clash:
                break

        await db.users.update_one(
            {"_id": ObjectId(current_user_id)},
            {"$set": {"referral_code": code}},
        )

    share_link = f"https://anonixx.com/join?ref={code}"

    return {
        "code":       code,
        "share_link": share_link,
        "message":    f"Share this link. You earn {REFERRER_REWARD} coins for every friend who joins.",
    }


@router.post("/apply")
async def apply_referral_code(
    body:            ApplyReferralRequest,
    current_user_id: str = Depends(get_current_user_id),
    db               = Depends(get_database),
):
    """Record a referral code at signup. Coins are credited later, at /complete."""
    code = body.code.strip().upper()

    # Can't refer yourself
    self_user = await db.users.find_one(
        {"_id": ObjectId(current_user_id)},
        {"referred_by": 1, "referral_code": 1},
    )
    if not self_user:
        raise HTTPException(status_code=404, detail="User not found.")
    if self_user.get("referred_by"):
        return {"message": "Referral already applied.", "applied": False}
    if self_user.get("referral_code") == code:
        raise HTTPException(status_code=400, detail="You cannot refer yourself.")

    # Find the referrer
    referrer = await db.users.find_one({"referral_code": code}, {"_id": 1})
    if not referrer:
        raise HTTPException(status_code=404, detail="Invalid referral code.")

    referrer_id = str(referrer["_id"])
    if referrer_id == current_user_id:
        raise HTTPException(status_code=400, detail="You cannot refer yourself.")

    await db.users.update_one(
        {"_id": ObjectId(current_user_id)},
        {"$set": {"referred_by": code, "referred_by_user_id": referrer_id}},
    )

    return {"message": "Code applied.", "applied": True}


async def credit_referral(db, user_id: str) -> bool:
    """Pay the inviter for a new account that joined with their code. Runs once per account
    (at sign-up); later calls do nothing. Returns True when it paid out."""
    claimed = await db.users.find_one_and_update(
        {"_id": ObjectId(user_id), "referred_by_user_id": {"$ne": None}, "referral_completed": {"$ne": True}},
        {"$set": {"referral_completed": True, "referral_completed_at": _now()}},
        {"referred_by_user_id": 1},
    )
    if not claimed:
        return False
    referrer_id = claimed["referred_by_user_id"]
    # A second account made on the inviter's own phone or browser earns nothing.
    if await shares_device(db, user_id, referrer_id):
        await db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"referral_blocked": "same_device"}})
        return False
    current_month = _now().strftime("%Y-%m")
    referrer = await db.users.find_one({"_id": ObjectId(referrer_id)}, {"monthly_ref_count": 1, "monthly_ref_month": 1})
    if not referrer:
        return False
    count = referrer.get("monthly_ref_count", 0) if referrer.get("monthly_ref_month") == current_month else 0
    if count >= MONTHLY_REF_CAP:
        return False
    await credit_coins(
        db=db, user_id=referrer_id, amount=REFERRER_REWARD, reason="referral_bonus",
        description="A friend joined using your link", meta={"referred_user_id": user_id},
    )
    await db.users.update_one(
        {"_id": ObjectId(referrer_id)},
        {"$set": {"monthly_ref_month": current_month, "monthly_ref_count": count + 1}, "$inc": {"total_referrals": 1}},
    )
    return True


@router.post("/complete")
async def complete_referral(
    current_user_id: str = Depends(get_current_user_id),
    db               = Depends(get_database),
):
    """Kept for older app builds: sign-up now pays the inviter itself."""
    paid = await credit_referral(db, current_user_id)
    return {"message": "You're in." if paid else "Already processed.", "processed": paid}


@router.get("/stats")
async def get_referral_stats(
    current_user_id: str = Depends(get_current_user_id),
    db               = Depends(get_database),
):
    user = await db.users.find_one(
        {"_id": ObjectId(current_user_id)},
        {"referral_code": 1, "total_referrals": 1},
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    code = user.get("referral_code")

    # Count coins earned via referrals
    pipeline = [
        {"$match": {"user_id": current_user_id, "reason": "referral_bonus", "transaction_type": "earn"}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]
    agg    = await db.coin_transactions.aggregate(pipeline).to_list(1)
    earned = agg[0]["total"] if agg else 0

    return {
        "referral_code":    code,
        "share_link":       f"https://anonixx.com/join?ref={code}" if code else None,
        "total_referred":   user.get("total_referrals", 0),
        "coins_earned":     earned,
        "reward_per_ref":   REFERRER_REWARD,
    }
