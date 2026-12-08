"""Ads Manager: businesses and individuals advertise in the feed and pay Anonixx directly.

Flow (as TikTok Ads Manager): verify the advertiser → build a campaign (ad, audience, budget) → pay
(card via Stripe or Paystack, PayPal, M-Pesa, or bank invoice) → a person reviews it → it runs as a
"Sponsored" feed ad, charged per 1,000 people reached from the prepaid budget → results. Unspent
budget from a rejected or stopped campaign becomes a refund an admin sends.

Safety: only allowed categories, no contact details or chat links, no wording that sells a person,
no adult targeting, and every advertiser and every ad is checked by a person first.
"""
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import httpx
from bson import Binary, ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

from app.api.v1.ads import _shop_link
from app.config import settings
from app.database import get_database
from app.dependencies import get_current_user_id, require_super_admin
from app.utils import ad_targeting as tg
from app.utils.audit import audit
from app.utils.contact_filter import contains_contact_info

log = logging.getLogger(__name__)
router = APIRouter(prefix="/ads-manager", tags=["Ads Manager"])

KINDS = {"business", "individual"}
CATEGORIES = {
    "beauty": "Beauty & grooming", "fashion": "Fashion", "food": "Food & drinks", "nightlife": "Nightlife & events",
    "travel": "Travel & stays", "fitness": "Fitness", "gifts": "Gifts & flowers", "tech": "Phones & tech",
    "music": "Music & DJs", "photo": "Photo & video", "art": "Art & design", "education": "Classes & tutoring",
    "apps": "Apps & services",
}
INDIVIDUAL_CATEGORIES = {"beauty", "fashion", "nightlife", "fitness", "music", "photo", "art", "education"}
CTAS = ["Shop now", "Book now", "Order now", "Learn more", "Get tickets", "Visit site", "Follow"]
METHODS = ("stripe", "paystack", "paypal", "mpesa", "bank")
DOC_TYPES = {"image/jpeg", "image/png", "image/webp", "application/pdf"}
DOC_MAX_BYTES = 3 * 1024 * 1024
DOC_KEEP_DAYS = 30
MEDIA_TYPES = {"image", "video"}
# Selling a person or meetups is never an ad, whatever the category.
_PERSON_WORDS = (
    "escort", "companion", "companionship", "massage", "happy ending", "meet up", "meetup", "hookup", "hook up",
    "my rates", "per session with me", "incall", "outcall", "gfe", "girlfriend experience", "sugar daddy",
    "sugar mummy", "sugar baby", "date me", "spend the night", "dm me", "nudes", "onlyfans", "fansly",
    "content for sale", "private show",
)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v):
    return v.isoformat() if isinstance(v, datetime) else None


def _oid(v: str, what: str = "Not found") -> ObjectId:
    if not ObjectId.is_valid(v or ""):
        raise HTTPException(status_code=404, detail=what)
    return ObjectId(v)


def price() -> float:
    return float(settings.AD_PRICE_PER_1000_USD)


def views_for(usd: float, rate: float) -> int:
    return int(usd / rate * 1000) if rate > 0 else 0


def spent_usd(ad: dict) -> float:
    return round((ad.get("views_billed") or 0) * (ad.get("rate_usd") or price()) / 1000, 2)


def methods_on() -> list:
    on = {
        "stripe": bool(settings.STRIPE_SECRET_KEY),
        "paystack": bool(settings.PAYSTACK_SECRET_KEY),
        "paypal": bool(settings.PAYPAL_CLIENT_ID and settings.PAYPAL_SECRET),
        "mpesa": bool(settings.MPESA_CONSUMER_KEY and settings.MPESA_PASSKEY),
        "bank": bool(settings.BANK_DETAILS.strip()),
    }
    return [m for m in METHODS if on[m]]


def _sells_a_person(*texts: Optional[str]) -> bool:
    low = " ".join(t for t in texts if isinstance(t, str)).lower()
    return any(w in low for w in _PERSON_WORDS)


def _check_words(*texts: Optional[str]) -> None:
    if tg.text_problem(*texts) or _sells_a_person(*texts):
        raise HTTPException(status_code=400, detail="This can't be advertised on Anonixx.")
    if any(contains_contact_info(t) for t in texts if t):
        raise HTTPException(status_code=400, detail="Leave out phone numbers, emails and handles. Your link does that.")


async def _notify(db, user_id: str, title: str, body: str) -> None:
    try:
        from app.api.v1.drops import send_push_notification
        await send_push_notification(user_id, title, body, db, data={"type": "ads_manager", "url": "/ads-manager"})
    except Exception as exc:
        log.warning("Ads Manager push skipped: %s", exc)


async def ensure_indexes(db) -> None:
    await db["advertisers"].create_index("user_id", unique=True, background=True)
    await db["advertisers"].create_index([("status", 1), ("created_at", 1)], background=True)
    await db["advertiser_docs"].create_index("advertiser_id", background=True)
    await db["advertiser_docs"].create_index("delete_at", expireAfterSeconds=0, background=True)
    await db["ad_payments"].create_index([("user_id", 1), ("created_at", -1)], background=True)
    await db["ad_payments"].create_index([("status", 1), ("method", 1)], background=True)
    await db["ad_payments"].create_index("provider_ref", background=True)
    await db["ad_refunds"].create_index([("status", 1), ("created_at", 1)], background=True)
    await db["feed_ads"].create_index([("ad_type", 1), ("created_by", 1), ("created_at", -1)], background=True)


# ==================== ADVERTISER ====================

def _advertiser_out(a: Optional[dict]) -> Optional[dict]:
    if not a:
        return None
    return {
        "id": str(a["_id"]), "kind": a["kind"], "name": a["name"], "category": a["category"], "country": a.get("country"),
        "email": a.get("email"), "phone": a.get("phone"), "website": a.get("website"), "reg_number": a.get("reg_number"),
        "logo_url": a.get("logo_url"), "status": a["status"], "note": a.get("note"), "has_document": bool(a.get("has_document")),
        "created_at": _iso(a.get("created_at")),
    }


@router.get("/rules")
async def rules():
    return {
        "price_per_1000_usd": price(), "min_budget_usd": settings.AD_MIN_BUDGET_USD,
        "categories": [{"id": k, "label": v, "individual": k in INDIVIDUAL_CATEGORIES} for k, v in CATEGORIES.items()],
        "ctas": CTAS, "methods": methods_on(), "usd_to_kes": settings.USD_TO_KES,
        "interests": [{"id": k, "label": v["label"]} for k, v in tg.INTERESTS.items() if not v["adult"]],
    }


@router.get("/me")
async def my_account(user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    return {"advertiser": _advertiser_out(await db["advertisers"].find_one({"user_id": user_id}))}


class AdvertiserBody(BaseModel):
    kind: Literal["business", "individual"]
    name: str = Field(..., min_length=2, max_length=60)
    category: str
    country: str = Field(..., min_length=2, max_length=60)
    email: str = Field(..., min_length=5, max_length=120)
    phone: str = Field(..., min_length=7, max_length=20)
    website: Optional[str] = Field(None, max_length=300)
    reg_number: Optional[str] = Field(None, max_length=60)
    logo_url: Optional[str] = Field(None, max_length=600)


@router.post("/advertiser")
async def apply(data: AdvertiserBody, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Sign up (or fix a rejected sign-up). A person checks it, with the ID or registration uploaded next."""
    user = await db["users"].find_one({"_id": ObjectId(user_id)}, {"age_verified": 1})
    if not user or not user.get("age_verified"):
        raise HTTPException(status_code=403, detail={"code": "age_required", "message": "Confirm you're 18+ to advertise."})
    if data.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail="Pick a category.")
    if data.kind == "individual" and data.category not in INDIVIDUAL_CATEGORIES:
        raise HTTPException(status_code=400, detail="That category is for businesses only.")
    if "@" not in data.email or "." not in data.email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Enter a valid email for receipts.")
    if tg.text_problem(data.name) or _sells_a_person(data.name):
        raise HTTPException(status_code=400, detail="That name can't advertise on Anonixx.")
    website = _shop_link(data.website.strip()) if data.website and data.website.strip() else None
    if data.kind == "business" and not (website or (data.reg_number or "").strip()):
        raise HTTPException(status_code=400, detail="Add your website or business registration number.")
    existing = await db["advertisers"].find_one({"user_id": user_id}, {"status": 1})
    if existing and existing["status"] == "approved":
        raise HTTPException(status_code=400, detail="Your account is already verified. Contact support to change it.")
    fields = {
        "kind": data.kind, "name": data.name.strip(), "category": data.category, "country": data.country.strip(),
        "email": data.email.strip().lower(), "phone": data.phone.strip(), "website": website,
        "reg_number": (data.reg_number or "").strip() or None, "logo_url": data.logo_url, "status": "pending",
        "note": None, "updated_at": now_utc(),
    }
    doc = await db["advertisers"].find_one_and_update(
        {"user_id": user_id}, {"$set": fields, "$setOnInsert": {"user_id": user_id, "created_at": now_utc(), "has_document": False}},
        upsert=True, return_document=ReturnDocument.AFTER,
    )
    return {"advertiser": _advertiser_out(doc)}


@router.post("/advertiser/document")
async def upload_document(file: UploadFile = File(...), user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """The ID (individuals) or registration certificate (businesses). Private: only a super admin sees
    it, and it's deleted 30 days after the decision."""
    adv = await db["advertisers"].find_one({"user_id": user_id})
    if not adv:
        raise HTTPException(status_code=400, detail="Fill in your details first.")
    if file.content_type not in DOC_TYPES:
        raise HTTPException(status_code=400, detail="Upload a photo (JPG, PNG) or a PDF.")
    data = await file.read(DOC_MAX_BYTES + 1)
    if len(data) > DOC_MAX_BYTES:
        raise HTTPException(status_code=400, detail="That file is too big. Max 3MB.")
    await db["advertiser_docs"].delete_many({"advertiser_id": str(adv["_id"])})
    await db["advertiser_docs"].insert_one({
        "advertiser_id": str(adv["_id"]), "data": Binary(data), "type": file.content_type, "size": len(data),
        "created_at": now_utc(), "delete_at": now_utc() + timedelta(days=90),
    })
    await db["advertisers"].update_one({"_id": adv["_id"]}, {"$set": {"has_document": True, "status": "pending"}})
    return {"ok": True}


async def _approved(db, user_id: str) -> dict:
    adv = await db["advertisers"].find_one({"user_id": user_id})
    if not adv or adv["status"] != "approved":
        raise HTTPException(status_code=403, detail={"code": "not_verified", "message": "Your account needs to be verified first."})
    return adv


# ==================== CAMPAIGNS ====================

class CampaignBody(BaseModel):
    title:      str = Field(..., min_length=2, max_length=500)
    media_url:  str = Field(..., max_length=600)
    media_type: str = "image"
    cover_url:  Optional[str] = Field(None, max_length=600)
    link_url:   str = Field(..., max_length=600)
    cta:        str = "Learn more"
    countries:  list[str] = []
    places:     list[str] = []
    interests:  list[str] = []
    hours_start: Optional[int] = Field(None, ge=0, le=23)
    hours_end:   Optional[int] = Field(None, ge=0, le=23)
    budget_usd: float = Field(..., gt=0, le=100000)


def _campaign_out(ad: dict, stats: Optional[dict] = None, payment: Optional[dict] = None, refund: Optional[dict] = None) -> dict:
    st = stats or {}
    seen, taps = st.get("seen", 0), st.get("tap", 0)
    return {
        "id": str(ad["_id"]), "title": ad["title"], "media_url": ad.get("media_url"), "media_type": ad.get("media_type"),
        "cover_url": ad.get("cover_url"), "link_url": ad.get("link_url"), "cta": ad.get("cta"),
        "advertiser_name": ad.get("advertiser_name"), "advertiser_avatar": ad.get("advertiser_avatar"),
        "countries": ad.get("countries") or [], "places": ad.get("places") or [], "interests": ad.get("interests") or [],
        "hours_start": ad.get("hours_start"), "hours_end": ad.get("hours_end"),
        "status": ad.get("status"), "active": ad.get("active", True) is not False, "review_note": ad.get("review_note"),
        "budget_usd": ad.get("budget_usd"), "spent_usd": spent_usd(ad), "rate_usd": ad.get("rate_usd"),
        "views_cap": ad.get("views_cap"), "reached": ad.get("views_billed") or 0,
        "views": seen, "taps": taps, "tap_rate": round(taps / seen * 100, 1) if seen else 0.0,
        "payment": payment, "refund": refund, "created_at": _iso(ad.get("created_at")),
    }


def _payment_out(p: Optional[dict]) -> Optional[dict]:
    if not p:
        return None
    return {
        "id": str(p["_id"]), "method": p["method"], "usd": p["usd"], "amount": p.get("amount"), "currency": p.get("currency"),
        "status": p["status"], "invoice": p.get("invoice"), "checkout_url": p.get("checkout_url"),
        "created_at": _iso(p.get("created_at")), "paid_at": _iso(p.get("paid_at")),
    }


def _refund_out(r: Optional[dict]) -> Optional[dict]:
    if not r:
        return None
    return {"id": str(r["_id"]), "usd": r["usd"], "status": r["status"], "method": r["method"],
            "created_at": _iso(r.get("created_at")), "refunded_at": _iso(r.get("refunded_at"))}


async def _stats(db, ids: list) -> dict:
    rows = await db["ad_events"].aggregate([
        {"$match": {"ad_id": {"$in": ids}, "type": {"$in": ["seen", "tap"]}}},
        {"$group": {"_id": {"a": "$ad_id", "t": "$type"}, "n": {"$sum": 1}}},
    ]).to_list(None)
    out: dict = {i: {} for i in ids}
    for r in rows:
        out.setdefault(r["_id"]["a"], {})[r["_id"]["t"]] = r["n"]
    return out


async def _with_money(db, ads: list) -> list:
    ids = [str(a["_id"]) for a in ads]
    stats = await _stats(db, ids)
    pays = {p["campaign_id"]: p async for p in db["ad_payments"].find({"campaign_id": {"$in": ids}}).sort("created_at", 1)}
    refunds = {r["campaign_id"]: r async for r in db["ad_refunds"].find({"campaign_id": {"$in": ids}})}
    return [_campaign_out(a, stats.get(str(a["_id"])), _payment_out(pays.get(str(a["_id"]))), _refund_out(refunds.get(str(a["_id"]))))
            for a in ads]


@router.post("/campaigns", status_code=201)
async def create_campaign(data: CampaignBody, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    adv = await _approved(db, user_id)
    if data.media_type not in MEDIA_TYPES:
        raise HTTPException(status_code=400, detail="Add a photo or a video.")
    from app.api.v1.drops import own_file
    if not own_file(data.media_url):
        raise HTTPException(status_code=400, detail="Upload the photo or video first.")
    if data.cta not in CTAS:
        raise HTTPException(status_code=400, detail="Pick one of the buttons.")
    if data.budget_usd < settings.AD_MIN_BUDGET_USD:
        raise HTTPException(status_code=400, detail=f"The smallest budget is ${settings.AD_MIN_BUDGET_USD:g}.")
    if (data.hours_start is None) != (data.hours_end is None):
        raise HTTPException(status_code=400, detail="Pick both a start and an end hour.")
    title = data.title.strip()
    _check_words(title)
    interests = [i for i in tg.clean_interests(data.interests) if i not in tg.ADULT_INTERESTS]
    if set(tg.interests_in(title)) & tg.ADULT_INTERESTS:
        raise HTTPException(status_code=400, detail="Adult products can't be advertised here.")
    rate = price()
    now = now_utc()
    doc = {
        "ad_type": "paid", "created_by": user_id, "advertiser_id": str(adv["_id"]), "category": adv["category"],
        "advertiser_name": adv["name"], "advertiser_avatar": adv.get("logo_url"),
        "title": title, "media_url": data.media_url, "media_type": data.media_type, "cover_url": data.cover_url,
        "link_url": _shop_link(data.link_url.strip()), "cta": data.cta,
        "countries": sorted({c.strip() for c in data.countries if isinstance(c, str) and c.strip()})[:50],
        "places": tg.clean_places(data.places), "interests": interests,
        "hours_start": data.hours_start, "hours_end": data.hours_end,
        "budget_usd": round(data.budget_usd, 2), "rate_usd": rate, "views_cap": views_for(data.budget_usd, rate),
        "views_billed": 0, "status": "unpaid", "active": True, "adult": False, "platforms": [],
        "starts_at": None, "expires_at": None, "n_seen": 0, "n_tap": 0, "created_at": now,
    }
    res = await db["feed_ads"].insert_one(doc)
    return {"id": str(res.inserted_id), "views": doc["views_cap"]}


@router.get("/campaigns")
async def my_campaigns(user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    ads = await db["feed_ads"].find({"ad_type": "paid", "created_by": user_id}).sort("created_at", -1).limit(100).to_list(100)
    for p in await db["ad_payments"].find({"user_id": user_id, "status": "pending", "method": {"$in": ["stripe", "paystack", "paypal"]}}).to_list(20):
        await _confirm(db, p)
    return {"campaigns": await _with_money(db, ads)}


async def _mine(db, user_id: str, campaign_id: str) -> dict:
    ad = await db["feed_ads"].find_one({"_id": _oid(campaign_id, "Campaign not found"), "ad_type": "paid", "created_by": user_id})
    if not ad:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return ad


@router.delete("/campaigns/{campaign_id}")
async def delete_unpaid(campaign_id: str, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    ad = await _mine(db, user_id, campaign_id)
    if ad["status"] != "unpaid":
        raise HTTPException(status_code=400, detail="Only unpaid campaigns can be deleted. Stop it instead.")
    await db["feed_ads"].delete_one({"_id": ad["_id"]})
    await db["ad_payments"].update_many({"campaign_id": campaign_id, "status": "pending"}, {"$set": {"status": "cancelled"}})
    return {"deleted": True}


class PauseBody(BaseModel):
    active: bool


@router.patch("/campaigns/{campaign_id}")
async def pause(campaign_id: str, data: PauseBody, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    ad = await _mine(db, user_id, campaign_id)
    if ad["status"] not in ("approved", "pending_review"):
        raise HTTPException(status_code=400, detail="This campaign isn't running.")
    await db["feed_ads"].update_one({"_id": ad["_id"]}, {"$set": {"active": data.active}})
    return {"active": data.active}


async def _refund_due(db, ad: dict, reason: str) -> float:
    """Records what comes back from a paid campaign that won't use all its budget."""
    pay = await db["ad_payments"].find_one({"campaign_id": str(ad["_id"]), "status": "paid"})
    if not pay:
        return 0.0
    usd = round(max(0.0, min(pay["usd"], (ad.get("budget_usd") or 0) - spent_usd(ad))), 2)
    if usd <= 0 or await db["ad_refunds"].find_one({"campaign_id": str(ad["_id"])}):
        return 0.0
    await db["ad_refunds"].insert_one({
        "campaign_id": str(ad["_id"]), "payment_id": str(pay["_id"]), "user_id": ad["created_by"], "method": pay["method"],
        "usd": usd, "reason": reason, "status": "due", "created_at": now_utc(),
    })
    return usd


@router.post("/campaigns/{campaign_id}/stop")
async def stop(campaign_id: str, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Ends the campaign for good; the unspent budget is refunded."""
    ad = await db["feed_ads"].find_one_and_update(
        {"_id": _oid(campaign_id), "ad_type": "paid", "created_by": user_id, "status": {"$in": ["approved", "pending_review"]}},
        {"$set": {"status": "ended", "active": False, "ended_at": now_utc()}}, return_document=ReturnDocument.AFTER,
    )
    if not ad:
        raise HTTPException(status_code=400, detail="This campaign has already ended.")
    return {"status": "ended", "refund_usd": await _refund_due(db, ad, "stopped")}


@router.get("/campaigns/{campaign_id}/report")
async def report(campaign_id: str, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    ad = await _mine(db, user_id, campaign_id)
    rows = await db["ad_events"].aggregate([
        {"$match": {"ad_id": str(ad["_id"]), "type": {"$in": ["seen", "tap"]}, "pl": {"$ne": None}}},
        {"$group": {"_id": {"p": "$pl", "t": "$type"}, "n": {"$sum": 1}}},
    ]).to_list(None)
    places: dict = {}
    for r in rows:
        row = places.setdefault(r["_id"]["p"], {"label": r["_id"]["p"], "views": 0, "taps": 0})
        row["views" if r["_id"]["t"] == "seen" else "taps"] += r["n"]
    return {"places": sorted(places.values(), key=lambda x: -x["views"])[:8], "versions": []}


@router.post("/estimate")
async def estimate(body: dict, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Roughly how many people active in the last 30 days the place targeting reaches."""
    q: dict = {"active_at": {"$gte": now_utc() - timedelta(days=30)}}
    countries = [c for c in (body.get("countries") or []) if isinstance(c, str)][:50]
    places = tg.clean_places(body.get("places") or [])
    where = ([{"country": {"$in": countries}}] if countries else []) + ([{"places": {"$in": places}}] if places else [])
    if where:
        q["$or"] = where
    n = await db["ad_viewers"].count_documents(q)
    return {"people": n // 10 * 10 if n >= 100 else n, "too_narrow": False}


@router.get("/places")
async def places(q: str = Query("", max_length=60), user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    from app.api.v1.ads import _place_rows
    rows = await _place_rows(db)
    term = tg.norm(q)
    hits = [r for r in rows if term in tg.norm(r["label"])] if term else sorted((r for r in rows if r["people"]), key=lambda r: -r["people"])
    if term:
        hits.sort(key=lambda r: (not tg.norm(r["label"]).startswith(term), -r["people"], r["label"]))
    return {"places": hits[:25]}


# ==================== PAYMENTS ====================

class PayBody(BaseModel):
    method: Literal["stripe", "paystack", "paypal", "mpesa", "bank"]
    phone: Optional[str] = Field(None, max_length=20)


def _return_url(pid: str, ok: bool = True) -> str:
    return f"{settings.WEB_URL.rstrip('/')}/ads-manager?{'paid' if ok else 'cancel'}={pid}"


async def _paypal_token() -> str:
    base = "https://api-m.paypal.com" if settings.PAYPAL_ENV == "live" else "https://api-m.sandbox.paypal.com"
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(f"{base}/v1/oauth2/token", data={"grant_type": "client_credentials"},
                         auth=(settings.PAYPAL_CLIENT_ID, settings.PAYPAL_SECRET))
        r.raise_for_status()
        return r.json()["access_token"]


def _paypal_base() -> str:
    return "https://api-m.paypal.com" if settings.PAYPAL_ENV == "live" else "https://api-m.sandbox.paypal.com"


def _kenyan(phone: Optional[str]) -> Optional[str]:
    p = (phone or "").strip().replace(" ", "").lstrip("+")
    if p.startswith("0"):
        p = "254" + p[1:]
    elif p.startswith(("7", "1")):
        p = "254" + p
    return p if len(p) == 12 and p.startswith("254") and p.isdigit() else None


@router.post("/campaigns/{campaign_id}/pay")
async def pay(campaign_id: str, data: PayBody, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Starts paying for a campaign. Card and PayPal return a page to open; M-Pesa sends a prompt to the
    phone; bank returns an invoice. The campaign goes to review once the money arrives."""
    ad = await _mine(db, user_id, campaign_id)
    if ad["status"] != "unpaid":
        raise HTTPException(status_code=400, detail="This campaign is already paid.")
    if data.method not in methods_on():
        raise HTTPException(status_code=400, detail="That payment method isn't available yet.")
    adv = await db["advertisers"].find_one({"_id": ObjectId(ad["advertiser_id"])})
    usd = float(ad["budget_usd"])
    await db["ad_payments"].update_many({"campaign_id": campaign_id, "status": "pending"}, {"$set": {"status": "cancelled"}})
    pay_doc = {"campaign_id": campaign_id, "user_id": user_id, "method": data.method, "usd": usd, "status": "pending", "created_at": now_utc()}
    pid = str((await db["ad_payments"].insert_one(pay_doc)).inserted_id)
    out: dict = {"payment_id": pid, "method": data.method}
    try:
        if data.method == "stripe":
            import stripe as stripe_sdk
            stripe_sdk.api_key = settings.STRIPE_SECRET_KEY
            sess = stripe_sdk.checkout.Session.create(
                mode="payment", customer_email=adv.get("email"),
                line_items=[{"quantity": 1, "price_data": {"currency": "usd", "unit_amount": int(round(usd * 100)),
                                                            "product_data": {"name": "Anonixx ad campaign"}}}],
                success_url=_return_url(pid), cancel_url=_return_url(pid, False),
                metadata={"product": "anonixx_ads", "payment_id": pid},
            )
            fields = {"provider_ref": sess.id, "checkout_url": sess.url, "amount": usd, "currency": "USD"}
        elif data.method == "paystack":
            amount = round(usd * settings.PAYSTACK_USD_RATE, 2)
            async with httpx.AsyncClient(timeout=20) as c:
                r = await c.post("https://api.paystack.co/transaction/initialize",
                                 headers={"Authorization": f"Bearer {settings.PAYSTACK_SECRET_KEY}"},
                                 json={"email": adv.get("email"), "amount": int(round(amount * 100)), "currency": settings.PAYSTACK_CURRENCY,
                                       "reference": pid, "callback_url": _return_url(pid)})
            body = r.json()
            if not body.get("status"):
                raise HTTPException(status_code=502, detail=body.get("message") or "Card payments are unavailable right now.")
            fields = {"provider_ref": pid, "checkout_url": body["data"]["authorization_url"], "amount": amount, "currency": settings.PAYSTACK_CURRENCY}
        elif data.method == "paypal":
            token = await _paypal_token()
            async with httpx.AsyncClient(timeout=20) as c:
                r = await c.post(f"{_paypal_base()}/v2/checkout/orders", headers={"Authorization": f"Bearer {token}"}, json={
                    "intent": "CAPTURE",
                    "purchase_units": [{"reference_id": pid, "description": "Anonixx ad campaign",
                                        "amount": {"currency_code": "USD", "value": f"{usd:.2f}"}}],
                    "application_context": {"return_url": _return_url(pid), "cancel_url": _return_url(pid, False),
                                            "brand_name": "Anonixx", "user_action": "PAY_NOW", "shipping_preference": "NO_SHIPPING"},
                })
            order = r.json()
            link = next((l["href"] for l in order.get("links", []) if l.get("rel") in ("approve", "payer-action")), None)
            if not link:
                raise HTTPException(status_code=502, detail="PayPal is unavailable right now.")
            fields = {"provider_ref": order["id"], "checkout_url": link, "amount": usd, "currency": "USD"}
        elif data.method == "mpesa":
            phone = _kenyan(data.phone or adv.get("phone"))
            if not phone:
                raise HTTPException(status_code=400, detail="Enter a Safaricom number.")
            from app.utils.mpesa import MPesaClient
            kes = int(math.ceil(usd * settings.USD_TO_KES))
            resp = await MPesaClient(callback_url=f"{settings.BASE_URL}/api/v1/ads-manager/mpesa/callback").stk_push(
                phone=phone, amount=kes, reference="ANON-ADS", description="Anonixx ad campaign")
            ref = resp.get("CheckoutRequestID") if resp.get("success") else None
            if not ref:
                raise HTTPException(status_code=502, detail="Could not reach M-Pesa. Try again.")
            fields = {"provider_ref": ref, "amount": kes, "currency": "KES", "phone": phone}
        else:
            invoice = f"ANX-{now_utc():%Y%m%d}-{pid[-6:].upper()}"
            fields = {"provider_ref": invoice, "invoice": invoice, "amount": usd, "currency": "USD"}
            out["bank_details"] = settings.BANK_DETAILS
    except HTTPException:
        await db["ad_payments"].update_one({"_id": ObjectId(pid)}, {"$set": {"status": "failed"}})
        raise
    except Exception as exc:
        log.warning("Ad payment start failed (%s): %s", data.method, exc)
        await db["ad_payments"].update_one({"_id": ObjectId(pid)}, {"$set": {"status": "failed"}})
        raise HTTPException(status_code=502, detail="Payment couldn't start. Try another method.")
    await db["ad_payments"].update_one({"_id": ObjectId(pid)}, {"$set": fields})
    await db["feed_ads"].update_one({"_id": ad["_id"]}, {"$set": {"payment_id": pid}})
    return {**out, **{k: fields.get(k) for k in ("checkout_url", "amount", "currency", "invoice")}}


async def _mark_paid(db, p: dict, ref: Optional[str] = None) -> bool:
    won = await db["ad_payments"].find_one_and_update(
        {"_id": p["_id"], "status": "pending"},
        {"$set": {"status": "paid", "paid_at": now_utc(), **({"receipt_ref": ref} if ref else {})}},
    )
    if not won:
        return False
    ad = await db["feed_ads"].find_one_and_update(
        {"_id": ObjectId(p["campaign_id"]), "status": "unpaid"}, {"$set": {"status": "pending_review", "paid_at": now_utc()}},
    )
    if ad:
        await _notify(db, p["user_id"], "Payment received", "Your campaign is in review. Usually within a day.")
    return True


async def _confirm(db, p: dict) -> str:
    """Asks the provider whether a pending payment went through."""
    if p["status"] != "pending":
        return p["status"]
    try:
        if p["method"] == "stripe":
            import stripe as stripe_sdk
            stripe_sdk.api_key = settings.STRIPE_SECRET_KEY
            sess = stripe_sdk.checkout.Session.retrieve(p["provider_ref"])
            if sess.payment_status == "paid":
                await db["ad_payments"].update_one({"_id": p["_id"]}, {"$set": {"payment_intent": sess.payment_intent}})
                await _mark_paid(db, p, sess.payment_intent)
                return "paid"
        elif p["method"] == "paystack":
            async with httpx.AsyncClient(timeout=20) as c:
                r = await c.get(f"https://api.paystack.co/transaction/verify/{p['provider_ref']}",
                                headers={"Authorization": f"Bearer {settings.PAYSTACK_SECRET_KEY}"})
            d = (r.json() or {}).get("data") or {}
            if d.get("status") == "success":
                await _mark_paid(db, p, str(d.get("id") or p["provider_ref"]))
                return "paid"
        elif p["method"] == "paypal":
            token = await _paypal_token()
            async with httpx.AsyncClient(timeout=20) as c:
                r = await c.post(f"{_paypal_base()}/v2/checkout/orders/{p['provider_ref']}/capture",
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
                order = r.json()
                if r.status_code >= 400:
                    order = (await c.get(f"{_paypal_base()}/v2/checkout/orders/{p['provider_ref']}",
                                         headers={"Authorization": f"Bearer {token}"})).json()
            if order.get("status") == "COMPLETED":
                caps = [cap for u in order.get("purchase_units", []) for cap in (u.get("payments") or {}).get("captures", [])]
                cid = caps[0]["id"] if caps else None
                await db["ad_payments"].update_one({"_id": p["_id"]}, {"$set": {"capture_id": cid}})
                await _mark_paid(db, p, cid)
                return "paid"
    except Exception as exc:
        log.info("Ad payment check skipped: %s", exc)
    return "pending"


@router.post("/payments/{payment_id}/confirm")
async def confirm(payment_id: str, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    p = await db["ad_payments"].find_one({"_id": _oid(payment_id), "user_id": user_id})
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    return {"status": await _confirm(db, p)}


@router.get("/payments/{payment_id}")
async def payment(payment_id: str, user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """A payment with what a receipt needs."""
    p = await db["ad_payments"].find_one({"_id": _oid(payment_id), "user_id": user_id})
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    ad = await db["feed_ads"].find_one({"_id": ObjectId(p["campaign_id"])}, {"title": 1, "views_cap": 1, "advertiser_id": 1})
    adv = await db["advertisers"].find_one({"_id": ObjectId(ad["advertiser_id"])}) if ad and ad.get("advertiser_id") else None
    return {**_payment_out(p), "receipt_ref": p.get("receipt_ref"), "campaign": (ad or {}).get("title", "")[:80],
            "views": (ad or {}).get("views_cap"), "billed_to": (adv or {}).get("name"), "email": (adv or {}).get("email"),
            "bank_details": settings.BANK_DETAILS if p["method"] == "bank" else None}


class MpesaCallback(BaseModel):
    Body: dict


@router.post("/mpesa/callback", include_in_schema=False)
async def mpesa_callback(payload: MpesaCallback, db = Depends(get_database)):
    try:
        stk = payload.Body.get("stkCallback", {})
        p = await db["ad_payments"].find_one({"provider_ref": stk.get("CheckoutRequestID"), "method": "mpesa", "status": "pending"})
        if p:
            if stk.get("ResultCode") == 0:
                items = stk.get("CallbackMetadata", {}).get("Item", [])
                ref = next((i.get("Value") for i in items if i.get("Name") == "MpesaReceiptNumber"), None)
                await _mark_paid(db, p, ref)
            else:
                await db["ad_payments"].update_one({"_id": p["_id"]}, {"$set": {"status": "failed", "fail_reason": stk.get("ResultDesc")}})
    except Exception as exc:
        log.warning("Ad M-Pesa callback failed: %s", exc)
    return {"ResultCode": 0, "ResultDesc": "Accepted"}


# ==================== ADMIN ====================

@router.get("/admin/overview")
async def admin_overview(admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    paid = await db["ad_payments"].aggregate([{"$match": {"status": "paid"}}, {"$group": {"_id": None, "usd": {"$sum": "$usd"}}}]).to_list(1)
    refunded = await db["ad_refunds"].aggregate([{"$match": {"status": "refunded"}}, {"$group": {"_id": None, "usd": {"$sum": "$usd"}}}]).to_list(1)
    return {
        "advertisers_pending": await db["advertisers"].count_documents({"status": "pending", "has_document": True}),
        "campaigns_pending": await db["feed_ads"].count_documents({"ad_type": "paid", "status": "pending_review"}),
        "bank_pending": await db["ad_payments"].count_documents({"method": "bank", "status": "pending"}),
        "refunds_due": await db["ad_refunds"].count_documents({"status": "due"}),
        "running": await db["feed_ads"].count_documents({"ad_type": "paid", "status": "approved", "active": {"$ne": False}}),
        "revenue_usd": round((paid[0]["usd"] if paid else 0) - (refunded[0]["usd"] if refunded else 0), 2),
    }


@router.get("/admin/advertisers")
async def admin_advertisers(status: str = Query("pending"), admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    q: dict = {"status": status} if status in ("pending", "approved", "rejected") else {}
    rows = await db["advertisers"].find(q).sort("created_at", -1).limit(200).to_list(200)
    return {"advertisers": [{**_advertiser_out(a), "user_id": a["user_id"]} for a in rows]}


@router.get("/admin/advertisers/{advertiser_id}/document")
async def admin_document(advertiser_id: str, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    doc = await db["advertiser_docs"].find_one({"advertiser_id": advertiser_id})
    if not doc:
        raise HTTPException(status_code=404, detail="No document")
    await audit(db, admin_id, "advertiser.document", "advertiser", advertiser_id)
    return Response(bytes(doc["data"]), media_type=doc["type"], headers={"Cache-Control": "no-store"})


class Decision(BaseModel):
    approve: bool
    note: Optional[str] = Field(None, max_length=300)


@router.post("/admin/advertisers/{advertiser_id}/decision")
async def admin_decide_advertiser(advertiser_id: str, data: Decision, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    if not data.approve and not (data.note or "").strip():
        raise HTTPException(status_code=400, detail="Say why, so they can fix it.")
    adv = await db["advertisers"].find_one_and_update(
        {"_id": _oid(advertiser_id)},
        {"$set": {"status": "approved" if data.approve else "rejected", "note": (data.note or "").strip() or None,
                  "decided_at": now_utc(), "decided_by": admin_id}},
        return_document=ReturnDocument.AFTER,
    )
    if not adv:
        raise HTTPException(status_code=404, detail="Advertiser not found")
    await db["advertiser_docs"].update_many({"advertiser_id": advertiser_id}, {"$set": {"delete_at": now_utc() + timedelta(days=DOC_KEEP_DAYS)}})
    await audit(db, admin_id, "advertiser.approve" if data.approve else "advertiser.reject", "advertiser", advertiser_id)
    await _notify(db, adv["user_id"], "You're verified." if data.approve else "Verification needs a fix",
                  "You can run ads on Anonixx now." if data.approve else (data.note or "")[:120])
    return {"status": adv["status"]}


@router.get("/admin/campaigns")
async def admin_campaigns(status: str = Query("pending_review"), admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    q: dict = {"ad_type": "paid"}
    if status != "all":
        q["status"] = status
    ads = await db["feed_ads"].find(q).sort("created_at", 1 if status == "pending_review" else -1).limit(200).to_list(200)
    return {"campaigns": await _with_money(db, ads)}


@router.post("/admin/campaigns/{campaign_id}/decision")
async def admin_decide_campaign(campaign_id: str, data: Decision, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    if not data.approve and not (data.note or "").strip():
        raise HTTPException(status_code=400, detail="Say why, so they can fix it.")
    ad = await db["feed_ads"].find_one_and_update(
        {"_id": _oid(campaign_id), "ad_type": "paid", "status": "pending_review"},
        {"$set": {"status": "approved" if data.approve else "rejected", "review_note": (data.note or "").strip() or None,
                  "reviewed_at": now_utc(), "reviewed_by": admin_id}},
        return_document=ReturnDocument.AFTER,
    )
    if not ad:
        raise HTTPException(status_code=404, detail="Nothing to review here")
    refund = 0.0 if data.approve else await _refund_due(db, ad, "rejected")
    await audit(db, admin_id, "campaign.approve" if data.approve else "campaign.reject", "ad", campaign_id)
    await _notify(db, ad["created_by"], "Your ad is live." if data.approve else "Your ad wasn't approved",
                  "It's showing in the feed now." if data.approve else f"{(data.note or '')[:90]} Your payment will be refunded.")
    return {"status": ad["status"], "refund_usd": refund}


@router.get("/admin/payments")
async def admin_payments(admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Bank invoices waiting for money, and refunds waiting to be sent."""
    bank = await db["ad_payments"].find({"method": "bank", "status": "pending"}).sort("created_at", 1).to_list(200)
    refunds = await db["ad_refunds"].find({"status": "due"}).sort("created_at", 1).to_list(200)
    names = {}
    for uid in {x["user_id"] for x in bank + refunds}:
        a = await db["advertisers"].find_one({"user_id": uid}, {"name": 1, "email": 1, "phone": 1})
        names[uid] = a or {}
    return {
        "bank": [{**_payment_out(p), "advertiser": names[p["user_id"]].get("name"), "email": names[p["user_id"]].get("email")} for p in bank],
        "refunds": [{**_refund_out(r), "reason": r.get("reason"), "advertiser": names[r["user_id"]].get("name"),
                     "email": names[r["user_id"]].get("email"), "phone": names[r["user_id"]].get("phone"),
                     "automatic": r["method"] in ("stripe", "paystack", "paypal")} for r in refunds],
    }


class MarkPaid(BaseModel):
    reference: str = Field(..., min_length=2, max_length=80)


@router.post("/admin/payments/{payment_id}/mark-paid")
async def admin_mark_paid(payment_id: str, data: MarkPaid, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    p = await db["ad_payments"].find_one({"_id": _oid(payment_id), "method": "bank", "status": "pending"})
    if not p or not await _mark_paid(db, p, data.reference.strip()):
        raise HTTPException(status_code=404, detail="Invoice not found or already paid")
    await audit(db, admin_id, "ad_payment.mark_paid", "ad_payment", payment_id)
    return {"status": "paid"}


class SendRefund(BaseModel):
    reference: Optional[str] = Field(None, max_length=80)


@router.post("/admin/refunds/{refund_id}/send")
async def admin_send_refund(refund_id: str, data: SendRefund, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Card and PayPal refunds go back through the provider; M-Pesa and bank ones are sent by hand,
    then recorded here with their reference."""
    r = await db["ad_refunds"].find_one({"_id": _oid(refund_id), "status": "due"})
    if not r:
        raise HTTPException(status_code=404, detail="Refund not found or already sent")
    p = await db["ad_payments"].find_one({"_id": ObjectId(r["payment_id"])})
    ref = (data.reference or "").strip() or None
    try:
        if r["method"] == "stripe":
            import stripe as stripe_sdk
            stripe_sdk.api_key = settings.STRIPE_SECRET_KEY
            ref = stripe_sdk.Refund.create(payment_intent=p["payment_intent"], amount=int(round(r["usd"] * 100))).id
        elif r["method"] == "paystack":
            async with httpx.AsyncClient(timeout=20) as c:
                res = await c.post("https://api.paystack.co/refund", headers={"Authorization": f"Bearer {settings.PAYSTACK_SECRET_KEY}"},
                                   json={"transaction": p["provider_ref"], "amount": int(round(r["usd"] * settings.PAYSTACK_USD_RATE * 100))})
            body = res.json()
            if not body.get("status"):
                raise HTTPException(status_code=502, detail=body.get("message") or "Paystack refused the refund.")
            ref = str((body.get("data") or {}).get("id") or "paystack")
        elif r["method"] == "paypal":
            token = await _paypal_token()
            async with httpx.AsyncClient(timeout=20) as c:
                res = await c.post(f"{_paypal_base()}/v2/payments/captures/{p['capture_id']}/refund",
                                   headers={"Authorization": f"Bearer {token}"}, json={"amount": {"value": f"{r['usd']:.2f}", "currency_code": "USD"}})
            if res.status_code >= 400:
                raise HTTPException(status_code=502, detail="PayPal refused the refund.")
            ref = res.json().get("id")
        elif not ref:
            raise HTTPException(status_code=400, detail="Send it first, then enter the M-Pesa or bank reference.")
    except HTTPException:
        raise
    except Exception as exc:
        log.warning("Ad refund failed: %s", exc)
        raise HTTPException(status_code=502, detail="The refund didn't go through. Try again.")
    await db["ad_refunds"].update_one({"_id": r["_id"]}, {"$set": {"status": "refunded", "refunded_at": now_utc(), "provider_ref": ref, "by": admin_id}})
    await audit(db, admin_id, "ad_refund.send", "ad_refund", refund_id)
    await _notify(db, r["user_id"], "Refund sent", f"${r['usd']:.2f} is on its way back to you.")
    return {"status": "refunded"}
