"""Daily rewards and milestones have ended: new accounts get the welcome coins, then buy.
These routes stay so older app builds get a clean "nothing to claim" instead of errors."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional
from bson import ObjectId

from app.database import get_database
from app.dependencies import get_current_user_id

router = APIRouter(prefix="/rewards", tags=["rewards"])


class ClaimRequest(BaseModel):
    device_id: Optional[str] = None


class MilestoneRequest(BaseModel):
    milestone_key: str


@router.post("/claim")
async def claim_daily_reward(body: ClaimRequest, current_user_id: str = Depends(get_current_user_id)):
    raise HTTPException(status_code=410, detail="Daily rewards have ended.")


@router.get("/streak")
async def get_streak(current_user_id: str = Depends(get_current_user_id), db=Depends(get_database)):
    user = await db.users.find_one({"_id": ObjectId(current_user_id)}, {"coin_balance": 1}) or {}
    return {
        "streak": 0, "can_claim": False, "reason_blocked": "Daily rewards have ended",
        "hours_until_next": 0, "streak_in_danger": False, "next_milestone": None,
        "next_milestone_bonus": 0, "monthly_claims": 0, "monthly_cap": 0,
        "coin_balance": user.get("coin_balance", 0),
    }


@router.post("/milestone")
async def award_milestone(body: MilestoneRequest, current_user_id: str = Depends(get_current_user_id)):
    return {"message": "Milestones have ended.", "awarded": False}
