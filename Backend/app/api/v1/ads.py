"""Main-feed ads. "house" ads are Anonixx promos (admin, free); "sponsored" ads are bought
by members per view, reviewed before showing, and refunded if rejected.

Targeting: country, county/state and city (by IP, utils/geoip.place_of), interests learned from
what people do (utils/taste + utils/ad_targeting), gender, age, hours of the day, spenders and
retargeting. Delivery samples each ad's tap rate (so weak ads slow down by themselves), boosts
relevant ones and picks the stronger of an ad's versions. Advertisers only ever see totals."""
import asyncio
import random

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from datetime import datetime, timezone, timedelta
from typing import Optional
from bson import ObjectId
from pymongo import ReturnDocument

from app.database import get_database
from app.dependencies import get_current_user_id, get_optional_user_id
from app.utils.coin_service import debit_coins, credit_coins

from app.dependencies import require_scope, require_super_admin
from app.utils.audit import audit
from app.utils.countries import NAME_BY_CODE, country_from_header
from app.utils import ad_targeting as tg, geoip, taste
from app.utils.fingerprint import fingerprint_hash
from app.utils.search_lexicon import KENYA_COUNTIES
router = APIRouter(prefix="/ads", tags=["Feed Ads"])

AD_COINS_PER_HOUR = 5
MAX_AD_HOURS      = 24 * 14
AD_MEDIA_TYPES    = {"image", "video", "gif", "audio"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


class AdCreate(BaseModel):
    title:          str
    media_url:      Optional[str] = None
    media_type:     str = "image"          # "image" | "video" | "gif" | "audio"
    # An ad can point at one of your own drops (opens its Link Up) or, for house ads, a URL.
    drop_id:        Optional[str] = None
    link_url:       Optional[str] = None
    duration_hours: int


PLATFORMS        = {"web", "app"}
DAILY_CAP        = 3                   # times one person sees the same ad per day
WEEKLY_CAP       = 6                   # and per week, so nobody tires of it
PRIOR_MISSES     = 30                  # a new ad is assumed to get about 1 tap in 30 views
VIEWER_STALE     = timedelta(hours=6)  # how often a viewer's place and interests are re-read
ACTIVE_DAYS      = 30                  # who counts as "people" in estimates and place lists
MAX_VERSIONS     = 3                   # A/B: the ad plus two more versions
EVENT_TYPES      = {"seen", "tap", "hide", "like", "unlike", "share"}
DEFAULT_CTA      = "Check it out"

# Member ads ("campaigns"): paid per view from a budget held up front.
COINS_PER_1000   = 50
BUSINESS_PER_1000 = 80                 # business ads: outside link, more review
MIN_BUDGET       = 50
MIN_ACCOUNT_DAYS = 7
MEMBER_CTAS      = {"Link Up", "Visit my Room", "See more"}
BUSINESS_CTAS    = {"Shop now", "Learn more", "Visit site", "Order now", "Book now"}
# Shorteners hide where a link goes; the rest are common scam hosts.
BLOCKED_HOSTS    = {
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rb.gy", "shorturl.at",
    "tiny.cc", "rebrand.ly", "s.id", "v.gd", "linktr.ee", "grabify.link", "iplogger.org", "wa.me", "t.me",
}
# Affiliate short links that are known shops (Jumia's JForce links) are fine.
ALLOWED_SHORT    = {"jmia.io", "jforce.jumia.co.ke"}
GENDERS          = {"male", "female", "nonbinary"}


def views_for(coins: int, rate: int = COINS_PER_1000) -> int:
    return coins * 1000 // rate


def coins_for(views: int, rate: int = COINS_PER_1000) -> int:
    return -(-views * rate // 1000)


def _rate(ad: dict) -> int:
    return ad.get("rate") or COINS_PER_1000


def _business_link(url: Optional[str]) -> str:
    from urllib.parse import urlparse
    url = (url or "").strip()
    try:
        u = urlparse(url)
    except ValueError:
        u = None
    host = (u.hostname or "").lower().removeprefix("www.") if u else ""
    if not u or u.scheme != "https" or "." not in host or u.username or u.password or len(url) > 500:
        raise HTTPException(status_code=400, detail="Use a full https:// link to your site.")
    if host not in ALLOWED_SHORT and any(host == b or host.endswith("." + b) for b in BLOCKED_HOSTS):
        raise HTTPException(status_code=400, detail="Link straight to your site, not a short link or chat.")
    return url


def _iso(v):
    return v.isoformat() if isinstance(v, datetime) else None


def _blocked_host(host: str) -> bool:
    return host not in ALLOWED_SHORT and any(host == b or host.endswith("." + b) for b in BLOCKED_HOSTS)


def _taste_key(user_id: Optional[str], device_id: Optional[str]) -> Optional[str]:
    """The viewer key taste profiles use (as drops._viewer_key)."""
    if user_id:
        return user_id
    return f"device:{fingerprint_hash(device_id)}" if isinstance(device_id, str) and 8 <= len(device_id) <= 80 else None


def _ad_interests(ad: dict) -> list:
    """What an ad is about: its chosen interests plus what its words say."""
    return sorted(set(ad.get("interests") or []) | set(tg.interests_in(ad.get("title"), ad.get("advertiser_name"))))


# ── places ──
_places_cache: dict = {"at": None, "rows": []}
_KENYA = {f"KE:{tg.norm(c)}": f"{c} County" for c in KENYA_COUNTIES}


async def _place_rows(db) -> list:
    """Every country, county/state and city people browse from, with how many (cached 10 minutes)."""
    now = now_utc()
    if _places_cache["at"] and now - _places_cache["at"] < timedelta(minutes=10):
        return _places_cache["rows"]
    since = {"active_at": {"$gte": now - timedelta(days=ACTIVE_DAYS)}}
    rows: list = []
    for r in await db["ad_viewers"].aggregate([
        {"$match": {**since, "country": {"$ne": None}}}, {"$group": {"_id": "$country", "n": {"$sum": 1}}},
    ]).to_list(None):
        rows.append({"kind": "country", "key": r["_id"], "label": r["_id"], "sub": None, "people": r["n"]})
    for field, kind in (("region", "region"), ("city", "city")):
        for r in await db["ad_viewers"].aggregate([
            {"$match": {**since, f"{field}_key": {"$ne": None}}},
            {"$group": {"_id": f"${field}_key", "n": {"$sum": 1}, "label": {"$first": f"${field}_label"},
                        "region": {"$first": "$region_label"}, "country": {"$first": "$country"}}},
        ]).to_list(None):
            sub = ", ".join(x for x in ((r.get("region") if kind == "city" else None), r.get("country")) if x)
            rows.append({"kind": kind, "key": r["_id"], "label": r["label"] or r["_id"], "sub": sub or None, "people": r["n"]})
    have = {r["key"] for r in rows}
    rows += [{"kind": "region", "key": k, "label": v, "sub": "Kenya", "people": 0} for k, v in _KENYA.items() if k not in have]
    have = {r["key"] for r in rows}
    rows += [{"kind": "country", "key": n, "label": n, "sub": None, "people": 0} for n in NAME_BY_CODE.values() if n not in have]
    _places_cache.update(at=now, rows=rows)
    return rows


async def _place_labels(db, keys: list) -> dict:
    if not keys:
        return {}
    known = {r["key"]: (f"{r['label']}, {r['sub']}" if r.get("sub") else r["label"]) for r in await _place_rows(db) if r["kind"] != "country"}
    out = {}
    for k in keys:
        cc, _, rest = k.partition(":")
        out[k] = known.get(k) or f"{rest.split(':')[-1].capitalize()}, {NAME_BY_CODE.get(cc, cc)}"
    return out


def _targeting(ad: dict) -> dict:
    """The targeting an ad carries, for the editors and review cards."""
    return {
        "countries": ad.get("countries") or [], "places": ad.get("places") or [], "interests": ad.get("interests") or [],
        "genders": ad.get("genders") or [], "age_min": ad.get("age_min"), "age_max": ad.get("age_max"),
        "hours_start": ad.get("hours_start"), "hours_end": ad.get("hours_end"),
        "retarget": bool(ad.get("retarget")), "lookalike": bool(ad.get("lookalike")), "spenders": bool(ad.get("spenders")),
        "goal": ad.get("goal") or "reach", "review_flags": ad.get("review_flags") or [],
        "versions": [{"title": ad["title"], "media_url": ad.get("media_url"), "media_type": ad.get("media_type")}]
                    + [{"title": v.get("title"), "media_url": v.get("media_url"), "media_type": v.get("media_type")} for v in ad.get("variants") or []],
    }


def format_ad(ad: dict) -> dict:
    return {
        "id":         str(ad["_id"]),
        "title":      ad["title"],
        "media_url":  ad.get("media_url"),
        "media_type": ad.get("media_type", "image"),
        "cover_url":  ad.get("cover_url"),
        "link_url":   ad["link_url"],
        "cta":        ad.get("cta") or DEFAULT_CTA,
        "advertiser_name":   ad.get("advertiser_name"),
        "advertiser_avatar": ad.get("advertiser_avatar"),
        "adult":      bool(ad.get("adult")),
        "ad_type":    ad.get("ad_type", "sponsored"),
        "status":     ad.get("status", "approved"),
        "expires_at": _iso(ad.get("expires_at")),
        "created_at": ad["created_at"].isoformat(),
    }


def _viewer(user_id: Optional[str], device_id: Optional[str]) -> Optional[str]:
    if user_id:
        return f"u:{user_id}"
    if isinstance(device_id, str) and 8 <= len(device_id) <= 80:
        return f"d:{device_id}"
    return None


def _age(dob) -> Optional[int]:
    try:
        d = datetime.fromisoformat(str(dob)[:10]).date()
    except (TypeError, ValueError):
        return None
    today = now_utc().date()
    return today.year - d.year - ((today.month, today.day) < (d.month, d.day))


def _oid(ad_id: str) -> ObjectId:
    if not ObjectId.is_valid(ad_id):
        raise HTTPException(status_code=404, detail="Ad not found")
    return ObjectId(ad_id)


async def ensure_indexes(db) -> None:
    await db["ad_viewers"].create_index("active_at", background=True)
    await db["ad_viewers"].create_index([("places", 1), ("active_at", -1)], background=True)
    await db["ad_viewers"].create_index([("interests", 1), ("active_at", -1)], background=True)
    await db["ad_events"].create_index("at", expireAfterSeconds=180 * 86400, background=True)
    await db["ad_events"].create_index([("ad_id", 1), ("type", 1)], background=True)
    await db["ad_events"].create_index([("viewer", 1), ("type", 1), ("at", -1)], background=True)


@router.get("/my-drops")
async def list_my_drops_for_ad(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Your own active drops, the only valid ad targets."""
    cursor = db["drops"].find(
        {"sender_id": current_user_id, "is_active": True, "expires_at": {"$gt": now_utc()}},
        {"confession": 1, "media_type": 1, "created_at": 1},
    ).sort("created_at", -1).limit(25)

    return {"drops": [
        {
            "id": str(d["_id"]),
            "confession": (d.get("confession") or "")[:120],
            "media_type": d.get("media_type"),
        }
        async for d in cursor
    ]}


@router.post("", status_code=201)
async def create_ad(
    data: AdCreate,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    if not data.title.strip():
        raise HTTPException(status_code=400, detail="Give your ad a title.")
    if data.media_type not in AD_MEDIA_TYPES:
        raise HTTPException(status_code=400, detail=f"media_type must be one of: {', '.join(AD_MEDIA_TYPES)}")
    if data.duration_hours <= 0 or data.duration_hours > MAX_AD_HOURS:
        raise HTTPException(status_code=400, detail=f"Duration must be between 1 and {MAX_AD_HOURS} hours.")

    link_url = None
    if data.drop_id:
        try:
            drop = await db["drops"].find_one({"_id": ObjectId(data.drop_id), "sender_id": current_user_id})
        except Exception:
            drop = None
        if not drop:
            raise HTTPException(status_code=400, detail="Pick one of your own Drops to link this ad to.")
        link_url = f"anonixx://drop/{data.drop_id}"
    elif data.link_url and data.link_url.strip():
        link_url = data.link_url.strip()
    else:
        raise HTTPException(status_code=400, detail="Link this ad to one of your Drops, or add a link for it to point to.")

    user = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"is_admin": 1})
    is_admin = bool(user and user.get("is_admin"))

    now = now_utc()
    doc = {
        "created_by":  current_user_id,
        "title":       data.title.strip(),
        "media_url":   data.media_url,
        "media_type":  data.media_type,
        "link_url":    link_url,
        "created_at":  now,
        "expires_at":  now + timedelta(hours=data.duration_hours),
    }

    if is_admin:
        # House ad — free, live immediately.
        doc["ad_type"] = "house"
        doc["status"]  = "approved"
        result = await db["feed_ads"].insert_one(doc)
        return {"id": str(result.inserted_id), "message": "House ad is live.", "status": "approved"}

    # Sponsored — pay up front, wait for a human to approve before it
    # reaches the whole feed's audience.
    cost = data.duration_hours * AD_COINS_PER_HOUR
    try:
        await debit_coins(
            db=db, user_id=current_user_id, amount=cost,
            reason="feed_ad", description=f"Feed ad for {data.duration_hours}h",
            meta={},
        )
    except ValueError as e:
        if "Insufficient" in str(e):
            raise HTTPException(status_code=402, detail=f"Not enough coins. You need {cost} coins for {data.duration_hours}h.")
        raise HTTPException(status_code=404, detail="User not found.")

    doc["ad_type"] = "sponsored"
    doc["status"]  = "pending_review"
    doc["coins_paid"] = cost
    result = await db["feed_ads"].insert_one(doc)
    return {"id": str(result.inserted_id), "coins_spent": cost, "message": "Submitted for review.", "status": "pending_review"}


def _aware(v):
    return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


async def _viewer_profile(db, request: Request, viewer: str, user_id: Optional[str], device_id: Optional[str],
                          me: dict, header_country: Optional[str], tz: Optional[str], platform: Optional[str]) -> dict:
    """Where the viewer is and what they're into, kept in ad_viewers and re-read every few hours.
    Used to match ads, estimate audiences and list places; never shown to anyone."""
    now = now_utc()
    doc = await db["ad_viewers"].find_one({"_id": viewer}) or {}
    place = geoip.place_of(geoip.client_ip(request))
    region_key, city_key = tg.place_keys(*place) if place else (None, None)
    moved = bool(region_key) and region_key != doc.get("region_key")
    refreshed = _aware(doc.get("refreshed_at"))
    if doc and not moved and refreshed and now - refreshed < VIEWER_STALE:
        active = _aware(doc.get("active_at"))
        if not active or active < now - timedelta(hours=1):
            await db["ad_viewers"].update_one({"_id": viewer}, {"$set": {"active_at": now, **({"tz": tz} if tz else {})}})
        return doc

    cc = place[0] if place else None
    country = (NAME_BY_CODE.get(cc) if cc else None) or header_country or me.get("location_country") or doc.get("country")
    interests = tg.viewer_interests(await taste.load(db, _taste_key(user_id, device_id)))
    spender = False
    if user_id:
        spender = bool(
            await db["drop_unlock_requests"].count_documents(
                {"requester_id": user_id, "paid_in": True, "created_at": {"$gte": now - timedelta(days=60)}}, limit=1)
            or await db["coin_transactions"].count_documents(
                {"user_id": user_id, "reason": {"$in": ["mpesa_purchase", "stripe_purchase", "iap_purchase"]},
                 "created_at": {"$gte": now - timedelta(days=90)}}, limit=1)
        )
    if region_key:
        where = {"region_key": region_key, "region_label": tg.clean_label(place[1]),
                 "city_key": city_key, "city_label": tg.clean_label(place[2]) if city_key else None}
    else:
        where = {k: doc.get(k) for k in ("region_key", "region_label", "city_key", "city_label")}
    fresh = {
        "uid": user_id, "country": country, **where,
        "places": [k for k in (where["region_key"], where["city_key"]) if k],
        "tz": tz or doc.get("tz"), "platform": platform or doc.get("platform"),
        "gender": me.get("gender") if me.get("gender") in GENDERS else None, "age": _age(me.get("date_of_birth")),
        "interests": interests, "spender": spender, "active_at": now, "refreshed_at": now,
    }
    await db["ad_viewers"].update_one({"_id": viewer}, {"$set": fresh}, upsert=True)
    return {"_id": viewer, **fresh}


_seeding: set = set()


async def _refresh_seed(db, ad: dict) -> None:
    """Lookalikes: the interests most common among people who tapped this advertiser's ads.
    Under 20 tappers there's nothing to learn from yet, so the ad's own interests stand in."""
    try:
        ids = [str(a["_id"]) async for a in db["feed_ads"].find({"created_by": ad.get("created_by")}, {"_id": 1}).limit(200)]
        tappers = await db["ad_events"].distinct("viewer", {"ad_id": {"$in": ids}, "type": "tap", "viewer": {"$ne": None},
                                                          "at": {"$gte": now_utc() - timedelta(days=90)}})
        seed = list(ad.get("interests") or [])
        if len(tappers) >= 20:
            rows = await db["ad_viewers"].aggregate([
                {"$match": {"_id": {"$in": tappers[:5000]}}}, {"$unwind": "$interests"},
                {"$group": {"_id": "$interests", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}, {"$limit": 5},
            ]).to_list(None)
            seed = [r["_id"] for r in rows] or seed
        await db["feed_ads"].update_one({"_id": ad["_id"]}, {"$set": {"seed": seed, "seed_at": now_utc(), "seed_tappers": len(tappers)}})
    except Exception:
        pass
    finally:
        _seeding.discard(str(ad["_id"]))


async def _retargetable(db, ad: dict, viewer: str, cache: dict) -> bool:
    """Saw one of this advertiser's other ads in the last 30 days and never tapped any."""
    owner = ad.get("created_by")
    if owner not in cache:
        cache[owner] = [str(a["_id"]) async for a in db["feed_ads"].find({"created_by": owner}, {"_id": 1}).limit(200)]
    others = [i for i in cache[owner] if i != str(ad["_id"])]
    if not others:
        return False
    since = now_utc() - timedelta(days=30)
    if not await db["ad_events"].count_documents({"viewer": viewer, "ad_id": {"$in": others}, "type": "seen", "at": {"$gte": since}}, limit=1):
        return False
    return not await db["ad_events"].count_documents({"viewer": viewer, "ad_id": {"$in": cache[owner]}, "type": "tap"}, limit=1)


def _sample(taps: int, seen: int) -> float:
    return random.betavariate(taps + 1, max(seen - taps, 0) + PRIOR_MISSES)


def _pick_version(ad: dict) -> int:
    """A/B: each version's tap rate is sampled and the higher draw shows, so the better version
    wins more views as evidence builds while the other still gets the odd chance."""
    versions = ad.get("variants") or []
    if not versions:
        return 0
    stats = ad.get("vs") or {}
    draws = [_sample((stats.get(str(i)) or {}).get("t", 0), (stats.get(str(i)) or {}).get("s", 0)) for i in range(len(versions) + 1)]
    return max(range(len(draws)), key=draws.__getitem__)


def _rank(ad: dict, interests: set, seen_today: set) -> float:
    seen, taps = ad.get("n_seen") or 0, ad.get("n_tap") or 0
    p = _sample(taps, seen)
    score = p if ad.get("goal") == "taps" else 0.01 + 0.4 * p + random.random() * 0.01
    if seen >= 400 and taps / seen < 0.003:
        score *= 0.3                                        # nobody taps it: slow it down
    score *= 1 + 0.25 * len(set(ad.get("interests") or []) & interests)
    if ad.get("lookalike") and set(ad.get("seed") or []) & interests:
        score *= 1.5
    if str(ad["_id"]) not in seen_today:
        score *= 1.2
    return score


@router.get("/active")
async def list_active_ads(
    request: Request,
    limit: int = Query(10, ge=1, le=30),
    platform: Optional[str] = Query(None),
    adult_ok: bool = Query(False),
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    x_country: Optional[str] = Header(None, alias="X-Country"),
    x_tz: Optional[str] = Header(None, alias="X-Tz"),
    db = Depends(get_database),
):
    """Ads for this viewer, best first: live, for their platform, place, interests, gender, age and
    hour, 18+ only when they said they're 18+, none hidden or already seen too often."""
    now = now_utc()
    # Premium perk: an ad-free feed. Enforced here rather than client-side so
    # it holds regardless of which app build is asking.
    if current_user_id:
        from app.api.v1.drops import is_premium_user_id
        if await is_premium_user_id(current_user_id, db):
            return {"ads": []}

    me: dict = {}
    if current_user_id and ObjectId.is_valid(current_user_id):
        me = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"gender": 1, "date_of_birth": 1, "location_country": 1}) or {}
    header_country = country_from_header(x_country)
    viewer = _viewer(current_user_id, x_device_id)
    tz = x_tz if isinstance(x_tz, str) and tg.local_hour(x_tz) is not None else None
    prof = await _viewer_profile(db, request, viewer, current_user_id, x_device_id, me, header_country, tz,
                                 platform if platform in PLATFORMS else None) if viewer else {}
    country = prof.get("country") or header_country or me.get("location_country")
    places = prof.get("places") or []
    interests = prof.get("interests") or []
    gender = me.get("gender") if me.get("gender") in GENDERS else None
    age = _age(me.get("date_of_birth"))

    location = [{"$and": [{"$or": [{"countries": {"$exists": False}}, {"countries": []}]},
                          {"$or": [{"places": {"$exists": False}}, {"places": []}]}]}]
    if country:
        location.append({"countries": country})
    if places:
        location.append({"places": {"$in": places}})
    query: dict = {
        "status": "approved",
        "active": {"$ne": False},
        "$and": [
            {"$or": [{"expires_at": None}, {"expires_at": {"$gt": now}}]},
            {"$or": [{"starts_at": None}, {"starts_at": {"$lte": now}}]},
            {"$or": location},
            {"$or": [{"interests": {"$exists": False}}, {"interests": []}, *([{"interests": {"$in": interests}}] if interests else [])]},
            {"$or": [{"genders": {"$exists": False}}, {"genders": []}, *([{"genders": gender}] if gender else [])]},
            {"$or": [{"age_min": None}, *([{"age_min": {"$lte": age}}] if age else [])]},
            {"$or": [{"age_max": None}, *([{"age_max": {"$gte": age}}] if age else [])]},
            {"$or": [{"paused_until": None}, {"paused_until": {"$lte": now}}]},
        ],
    }
    if platform in PLATFORMS:
        query["$and"].append({"$or": [{"platforms": {"$exists": False}}, {"platforms": []}, {"platforms": platform}]})
    if not adult_ok:
        query["adult"] = {"$ne": True}
    if not prof.get("spender"):
        query["spenders"] = {"$ne": True}
    if not viewer:
        query["retarget"] = {"$ne": True}

    seen_today: set = set()
    if viewer:
        day, week = now - timedelta(days=1), now - timedelta(days=7)
        hidden = await db["ad_events"].distinct("ad_id", {"viewer": viewer, "type": "hide"})
        def views_since(since):
            return db["ad_events"].aggregate([
                {"$match": {"viewer": viewer, "type": "seen", "at": {"$gte": since}}},
                {"$group": {"_id": "$ad_id", "n": {"$sum": 1}}},
            ]).to_list(None)
        today = {r["_id"]: r["n"] for r in await views_since(day)}
        this_week = {r["_id"]: r["n"] for r in await views_since(week)}
        seen_today = set(today)
        tired = {i for i, n in today.items() if n >= DAILY_CAP} | {i for i, n in this_week.items() if n >= WEEKLY_CAP}
        skip = [ObjectId(i) for i in {*hidden, *tired} if ObjectId.is_valid(i)]
        if skip:
            query["_id"] = {"$nin": skip}

    candidates = await db["feed_ads"].find(query).sort("created_at", -1).limit(60).to_list(60)
    hour = tg.local_hour(tz or prof.get("tz") or tg.COUNTRY_TZ.get(country))
    vi, owners, ranked = set(interests), {}, []
    for ad in candidates:
        if not tg.in_hours(ad.get("hours_start"), ad.get("hours_end"), hour):
            continue
        if ad.get("retarget") and not await _retargetable(db, ad, viewer, owners):
            continue
        if ad.get("lookalike") and str(ad["_id"]) not in _seeding:
            at = _aware(ad.get("seed_at"))
            if not at or at < now - timedelta(hours=24):
                _seeding.add(str(ad["_id"]))
                asyncio.create_task(_refresh_seed(db, ad))
        ranked.append((_rank(ad, vi, seen_today), ad))
    ranked.sort(key=lambda r: -r[0])
    return {"ads": await _for_feed(db, [a for _, a in ranked[:limit]], viewer)}


async def _thread_id(db, ad: dict) -> str:
    """An ad's comments live on a hidden drop with no owner, so the drop comment endpoints
    (replies, GIFs, voice notes, likes) serve ads too. Made the first time the ad is shown."""
    if ad.get("thread_id"):
        return ad["thread_id"]
    res = await db["drops"].insert_one({
        "ad_id": str(ad["_id"]), "kind": "ad_thread", "is_active": False,
        "confession": "", "thread_count": 0, "created_at": now_utc(),
    })
    tid = str(res.inserted_id)
    won = await db["feed_ads"].find_one_and_update(
        {"_id": ad["_id"], "thread_id": {"$exists": False}}, {"$set": {"thread_id": tid}},
        projection={"thread_id": 1}, return_document=ReturnDocument.AFTER,
    )
    if won:
        return tid
    await db["drops"].delete_one({"_id": res.inserted_id})   # another request made it first
    return (await db["feed_ads"].find_one({"_id": ad["_id"]}, {"thread_id": 1}))["thread_id"]


async def _for_feed(db, ads: list, viewer: Optional[str]) -> list:
    """Feed ads like drops: who it's from, likes, comments and shares."""
    if not ads:
        return []
    ids = [str(a["_id"]) for a in ads]
    counts = {(r["_id"]["a"], r["_id"]["t"]): r["n"] for r in await db["ad_events"].aggregate([
        {"$match": {"ad_id": {"$in": ids}, "type": {"$in": ["like", "share"]}}},
        {"$group": {"_id": {"a": "$ad_id", "t": "$type"}, "n": {"$sum": 1}}},
    ]).to_list(None)}
    liked = set(await db["ad_events"].distinct("ad_id", {"ad_id": {"$in": ids}, "viewer": viewer, "type": "like"})) if viewer else set()

    thread_ids = [await _thread_id(db, a) for a in ads]
    threads = {str(d["_id"]): d.get("thread_count", 0) async for d in db["drops"].find(
        {"_id": {"$in": [ObjectId(t) for t in thread_ids]}}, {"thread_count": 1})}

    # A member's ad shows the member's own name and picture.
    members = [ObjectId(a["created_by"]) for a in ads if a.get("ad_type") == "sponsored" and a.get("target_type") != "business"
               and ObjectId.is_valid(a.get("created_by") or "")]
    people = {str(u["_id"]): u async for u in db["users"].find(
        {"_id": {"$in": members}}, {"anonymous_name": 1, "avatar_url": 1, "gender": 1})} if members else {}

    out = []
    for a, tid in zip(ads, thread_ids):
        aid, member = str(a["_id"]), people.get(a.get("created_by"))
        version = _pick_version(a)
        if version:
            v = a["variants"][version - 1]
            a = {**a, "title": v.get("title") or a["title"],
                 **({"media_url": v["media_url"], "media_type": v.get("media_type") or "image", "cover_url": v.get("cover_url")}
                    if v.get("media_url") else {})}
        out.append({
            **format_ad(a),
            "variant":        version,
            "advertiser_name":   (member or {}).get("anonymous_name") or a.get("advertiser_name") or "Anonixx",
            "advertiser_avatar": (member or {}).get("avatar_url") if member else a.get("advertiser_avatar"),
            "advertiser_gender": (member or {}).get("gender") if member else None,
            "advertiser_id":     a.get("created_by") if member else None,
            "thread_id":      tid,
            "likes_count":    counts.get((aid, "like"), 0),
            "comments_count": threads.get(tid, 0),
            "shares_count":   counts.get((aid, "share"), 0),
            "liked":          aid in liked,
        })
    return out


class AdEvent(BaseModel):
    type: str
    variant: Optional[int] = Field(None, ge=0, le=MAX_VERSIONS - 1)


@router.post("/{ad_id}/event", status_code=204)
async def record_ad_event(
    ad_id: str,
    data: AdEvent,
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    db = Depends(get_database),
):
    if data.type not in EVENT_TYPES:
        raise HTTPException(status_code=400, detail="Unknown ad event")
    _oid(ad_id)
    viewer = _viewer(current_user_id, x_device_id)
    if data.type in ("hide", "like", "unlike") and not viewer:
        return None
    if data.type == "unlike":
        await db["ad_events"].delete_many({"ad_id": ad_id, "viewer": viewer, "type": "like"})
        return None
    if data.type in ("hide", "like") and await db["ad_events"].count_documents({"ad_id": ad_id, "viewer": viewer, "type": data.type}, limit=1):
        return None
    if data.type == "seen":
        await _bill_view(db, ad_id, viewer)
    await _log_event(db, ad_id, viewer, data.type, data.variant, _taste_key(current_user_id, x_device_id))
    return None


async def _log_event(db, ad_id: str, viewer: Optional[str], kind: str, variant: Optional[int], taste_key: Optional[str]) -> None:
    """Stores the event with the viewer's area (for the advertiser's totals by place), keeps the ad's
    and version's counters for delivery, and lets taps and hides teach the viewer's interests."""
    doc = {"ad_id": ad_id, "viewer": viewer, "type": kind, "at": now_utc()}
    if kind in ("seen", "tap"):
        inc = {"n_seen" if kind == "seen" else "n_tap": 1}
        if variant is not None:
            doc["v"] = variant
            inc[f"vs.{variant}.{'s' if kind == 'seen' else 't'}"] = 1
        prof = await db["ad_viewers"].find_one({"_id": viewer}, {"region_label": 1, "country": 1}) if viewer else None
        if prof:
            doc["pl"] = ", ".join(x for x in (prof.get("region_label"), prof.get("country")) if x) or None
        await db["feed_ads"].update_one({"_id": ObjectId(ad_id)}, {"$inc": inc})
    await db["ad_events"].insert_one(doc)
    if kind in ("tap", "hide") and taste_key:
        ad = await db["feed_ads"].find_one({"_id": ObjectId(ad_id)}, {"interests": 1, "title": 1, "advertiser_name": 1})
        if ad:
            await taste.bump(db, taste_key, [f"ad:{i}" for i in _ad_interests(ad)], 3 if kind == "tap" else -2)


async def _bill_view(db, ad_id: str, viewer: Optional[str]) -> None:
    """A member ad pays for one view per person per day, from its budget. The budget used up,
    it finishes; the day's cap used up, it rests until tomorrow."""
    ad = await db["feed_ads"].find_one({"_id": ObjectId(ad_id), "ad_type": "sponsored", "views_cap": {"$exists": True}, "status": "approved"})
    if not ad:
        return
    now = now_utc()
    if viewer and await db["ad_events"].count_documents(
        {"ad_id": ad_id, "viewer": viewer, "type": "seen", "at": {"$gte": now - timedelta(days=1)}}, limit=1,
    ):
        return
    today = now.date().isoformat()
    day_views = (ad.get("day_views") or 0) + 1 if ad.get("day") == today else 1
    billed = (ad.get("views_billed") or 0) + 1
    update: dict = {"views_billed": billed, "day": today, "day_views": day_views}
    if billed >= ad["views_cap"]:
        update["status"] = "finished"
    elif ad.get("day_cap") and day_views >= ad["day_cap"]:
        update["paused_until"] = datetime.combine(now.date() + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
    await db["feed_ads"].update_one({"_id": ad["_id"]}, {"$set": update})


@router.get("/{ad_id}/go", include_in_schema=False)
async def open_ad(
    ad_id: str,
    v: Optional[str] = Query(None, max_length=80),
    c: Optional[str] = Query(None, max_length=1),
    db = Depends(get_database),
):
    """The ad's tracking link: counts the tap, then sends the viewer on to the advertiser.
    The feed counts its own taps first (with the viewer and version) and passes c=0."""
    ad = await db["feed_ads"].find_one({"_id": _oid(ad_id)}, {"link_url": 1})
    url = (ad or {}).get("link_url") or ""
    if not url.startswith(("https://", "http://")):
        raise HTTPException(status_code=404, detail="Ad not found")
    if c != "0":
        viewer = f"d:{v}" if v and 8 <= len(v) <= 80 else None
        await _log_event(db, ad_id, viewer, "tap", None, _taste_key(None, v) if viewer else None)
    return RedirectResponse(url, status_code=302)


# ==================== ADMIN ====================

@router.get("/admin/pending")
async def list_pending_ads(
    admin_id: str = Depends(require_scope("content")),
    db = Depends(get_database),
):
    ads = await db["feed_ads"].find({"status": "pending_review"}).sort("created_at", 1).to_list(200)
    labels = await _place_labels(db, sorted({k for a in ads for k in a.get("places") or []}))
    return {"ads": [{**format_ad(a), **_targeting(a), "rate": _rate(a), "budget_coins": a.get("budget_coins"),
                     "place_labels": {k: labels[k] for k in a.get("places") or []}} for a in ads]}


@router.patch("/admin/{ad_id}/approve")
async def approve_ad(
    ad_id: str,
    admin_id: str = Depends(require_scope("content")),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(ad_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid ad ID")
    result = await db["feed_ads"].update_one({"_id": oid}, {"$set": {"status": "approved"}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Ad not found")
    await audit(db, admin_id, "ad.approve", "ad", ad_id)
    return {"id": ad_id, "status": "approved"}


@router.patch("/admin/{ad_id}/reject")
async def reject_ad(
    ad_id: str,
    admin_id: str = Depends(require_scope("content")),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(ad_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid ad ID")

    ad = await db["feed_ads"].find_one({"_id": oid})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")

    await db["feed_ads"].update_one({"_id": oid}, {"$set": {"status": "rejected"}})

    coins_paid = ad.get("coins_paid", 0)
    if coins_paid and ad.get("created_by"):
        try:
            await credit_coins(
                db=db, user_id=ad["created_by"], amount=coins_paid,
                reason="feed_ad_refund", description="Ad rejected — refund",
                meta={"ad_id": ad_id},
            )
        except ValueError:
            pass

    await audit(db, admin_id, "ad.reject", "ad", ad_id)
    return {"id": ad_id, "status": "rejected", "refunded": coins_paid}


class AdminAdBody(BaseModel):
    title:      str = Field(..., max_length=900)
    link_url:   str = Field(..., max_length=2000)
    media_url:  Optional[str] = None
    media_type: str = "image"
    cover_url:  Optional[str] = None
    cta:        Optional[str] = Field(None, max_length=30)
    advertiser_name:   Optional[str] = Field(None, max_length=40)
    advertiser_avatar: Optional[str] = Field(None, max_length=2000)
    adult:      bool = False
    platforms:  list[str] = []
    countries:  list[str] = []
    starts_at:  Optional[datetime] = None
    ends_at:    Optional[datetime] = None
    active:     bool = True
    places:     list[str] = []
    interests:  list[str] = []
    hours_start: Optional[int] = Field(None, ge=0, le=23)
    hours_end:   Optional[int] = Field(None, ge=0, le=23)


class AdminAdPatch(BaseModel):
    title:      Optional[str] = Field(None, max_length=900)
    link_url:   Optional[str] = Field(None, max_length=2000)
    media_url:  Optional[str] = None
    media_type: Optional[str] = None
    cover_url:  Optional[str] = None
    cta:        Optional[str] = Field(None, max_length=30)
    advertiser_name:   Optional[str] = Field(None, max_length=40)
    advertiser_avatar: Optional[str] = Field(None, max_length=2000)
    adult:      Optional[bool] = None
    platforms:  Optional[list[str]] = None
    countries:  Optional[list[str]] = None
    starts_at:  Optional[datetime] = None
    ends_at:    Optional[datetime] = None
    active:     Optional[bool] = None
    places:     Optional[list[str]] = None
    interests:  Optional[list[str]] = None
    hours_start: Optional[int] = Field(None, ge=0, le=23)
    hours_end:   Optional[int] = Field(None, ge=0, le=23)


def _clean_ad(fields: dict) -> dict:
    out = dict(fields)
    if "title" in out:
        out["title"] = (out["title"] or "").strip()
        if not out["title"]:
            raise HTTPException(status_code=400, detail="Write the ad's caption.")
    if "link_url" in out:
        url = (out["link_url"] or "").strip()
        if not url.startswith(("https://", "http://", "anonixx://")):
            raise HTTPException(status_code=400, detail="The link has to start with https://")
        out["link_url"] = url
    if out.get("media_type") is not None and out["media_type"] not in AD_MEDIA_TYPES:
        raise HTTPException(status_code=400, detail=f"media_type must be one of: {', '.join(sorted(AD_MEDIA_TYPES))}")
    if out.get("platforms") is not None:
        out["platforms"] = sorted({p for p in out["platforms"] if p in PLATFORMS})
    if out.get("countries") is not None:
        out["countries"] = sorted({c.strip() for c in out["countries"] if isinstance(c, str) and c.strip()})[:50]
    if out.get("places") is not None:
        out["places"] = tg.clean_places(out["places"])
    if out.get("interests") is not None:
        out["interests"] = tg.clean_interests(out["interests"])
        if set(out["interests"]) & tg.ADULT_INTERESTS:
            out["adult"] = True
    for k in ("cta", "advertiser_name", "advertiser_avatar"):
        if k in out:
            out[k] = (out[k] or "").strip() or None
    for k in ("starts_at", "ends_at"):
        v = out.get(k)
        if isinstance(v, datetime) and v.tzinfo is None:
            out[k] = v.replace(tzinfo=timezone.utc)
    if "ends_at" in out:
        out["expires_at"] = out.pop("ends_at")
    return out


async def _stats(db, ids: list) -> dict:
    rows = await db["ad_events"].aggregate([
        {"$match": {"ad_id": {"$in": ids}}},
        {"$group": {"_id": {"a": "$ad_id", "t": "$type"}, "n": {"$sum": 1}}},
    ]).to_list(None)
    out: dict = {i: {"seen": 0, "tap": 0, "hide": 0, "like": 0, "share": 0} for i in ids}
    for r in rows:
        if r["_id"]["t"] in out.get(r["_id"]["a"], {}):
            out[r["_id"]["a"]][r["_id"]["t"]] = r["n"]
    return out


@router.get("/admin/all")
async def list_all_ads(admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Every ad with its numbers: views, taps, tap rate, likes, hides."""
    ads = await db["feed_ads"].find({"status": {"$ne": "rejected"}}).sort("created_at", -1).limit(200).to_list(200)
    stats = await _stats(db, [str(a["_id"]) for a in ads])
    tids = [ObjectId(a["thread_id"]) for a in ads if ObjectId.is_valid(a.get("thread_id") or "")]
    comments = {str(d["_id"]): d.get("thread_count", 0) async for d in db["drops"].find({"_id": {"$in": tids}}, {"thread_count": 1})} if tids else {}
    now = now_utc()
    labels = await _place_labels(db, sorted({k for a in ads for k in a.get("places") or []}))
    out = []
    for a in ads:
        st = stats[str(a["_id"])]
        exp = a.get("expires_at")
        if isinstance(exp, datetime) and exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        out.append({
            **format_ad(a),
            **_targeting(a),
            "place_labels": {k: labels[k] for k in a.get("places") or []},
            "rate": _rate(a), "budget_coins": a.get("budget_coins"),
            "platforms": a.get("platforms") or [],
            "starts_at": _iso(a.get("starts_at")),
            "active":    a.get("active", True) is not False,
            "ended":     bool(exp and exp <= now),
            "views": st["seen"], "taps": st["tap"], "likes": st["like"], "hides": st["hide"], "shares": st["share"],
            "comments": comments.get(a.get("thread_id"), 0),
            "tap_rate": round(st["tap"] / st["seen"] * 100, 1) if st["seen"] else 0.0,
        })
    return {"ads": out}


@router.post("/admin", status_code=201)
async def create_admin_ad(data: AdminAdBody, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    doc = _clean_ad(data.model_dump())
    doc.update({"created_by": admin_id, "ad_type": "house", "status": "approved", "created_at": now_utc()})
    res = await db["feed_ads"].insert_one(doc)
    await audit(db, admin_id, "ad.create", "ad", str(res.inserted_id))
    return {"id": str(res.inserted_id)}


@router.patch("/admin/{ad_id}")
async def edit_admin_ad(ad_id: str, data: AdminAdPatch, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    fields = _clean_ad(data.model_dump(exclude_unset=True))
    if not fields:
        return {"id": ad_id}
    res = await db["feed_ads"].update_one({"_id": _oid(ad_id)}, {"$set": fields})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Ad not found")
    await audit(db, admin_id, "ad.edit", "ad", ad_id)
    return {"id": ad_id}


@router.delete("/admin/{ad_id}")
async def delete_admin_ad(ad_id: str, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    ad = await db["feed_ads"].find_one_and_delete({"_id": _oid(ad_id)})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")
    refund = 0
    if ad.get("ad_type") == "sponsored" and ad.get("created_by") and ad.get("status") in ("approved", "pending_review"):
        paid = ad.get("budget_coins") or ad.get("coins_paid") or 0
        refund = max(0, paid - coins_for(ad.get("views_billed") or 0, _rate(ad))) if ad.get("views_cap") else paid
        if refund:
            await credit_coins(db=db, user_id=ad["created_by"], amount=refund, reason="feed_ad_refund",
                               description="Ad removed by Anonixx, unused budget", meta={"ad_id": ad_id})
    if ad.get("thread_id") and ObjectId.is_valid(ad["thread_id"]):
        await db["drops"].delete_one({"_id": ObjectId(ad["thread_id"]), "kind": "ad_thread"})
        await db["drop_threads"].delete_many({"drop_id": ad["thread_id"]})
    await audit(db, admin_id, "ad.delete", "ad", ad_id)
    return {"id": ad_id, "deleted": True, "refunded": refund}


# ==================== MEMBER ADS ====================

class VersionBody(BaseModel):
    title:      str = Field("", max_length=900)
    media_url:  Optional[str] = None
    media_type: str = "image"
    cover_url:  Optional[str] = None


class CampaignBody(BaseModel):
    target_type:  str                                  # "drop" | "room" | "business"
    link_url:     Optional[str] = None                 # business: their https site
    advertiser_name:   Optional[str] = Field(None, max_length=40)
    advertiser_avatar: Optional[str] = None
    drop_id:      Optional[str] = None
    title:        str = Field(..., max_length=900)
    media_url:    Optional[str] = None
    media_type:   str = "image"
    cover_url:    Optional[str] = None
    cta:          str = "See more"
    countries:    list[str] = []
    genders:      list[str] = []
    age_min:      Optional[int] = Field(None, ge=18, le=99)
    age_max:      Optional[int] = Field(None, ge=18, le=99)
    budget_coins: int = Field(..., ge=MIN_BUDGET, le=100000)
    daily_coins:  Optional[int] = Field(None, ge=10, le=100000)
    places:       list[str] = []                       # "KE:nairobi" (county/state) or "KE:nairobi:westlands" (city)
    interests:    list[str] = []
    spenders:     bool = False                         # only people who buy coins or pay for link ups
    retarget:     bool = False                         # only people who saw your other ads and didn't tap
    lookalike:    bool = False                         # favour people like those who tap your ads
    goal:         str = "reach"                        # "reach" | "taps"
    hours_start:  Optional[int] = Field(None, ge=0, le=23)
    hours_end:    Optional[int] = Field(None, ge=0, le=23)
    variants:     list[VersionBody] = Field([], max_length=MAX_VERSIONS - 1)


class EstimateBody(BaseModel):
    countries: list[str] = []
    places:    list[str] = []
    interests: list[str] = []
    genders:   list[str] = []
    age_min:   Optional[int] = Field(None, ge=18, le=99)
    age_max:   Optional[int] = Field(None, ge=18, le=99)
    spenders:  bool = False
    retarget:  bool = False


async def _estimate(db, *, countries: list, places: list, interests: list, genders: list, age_min: Optional[int],
                    age_max: Optional[int], spenders: bool, retarget_owner: Optional[str]) -> int:
    """How many people active in the last ACTIVE_DAYS match."""
    q: dict = {"active_at": {"$gte": now_utc() - timedelta(days=ACTIVE_DAYS)}}
    where = ([{"country": {"$in": countries}}] if countries else []) + ([{"places": {"$in": places}}] if places else [])
    if where:
        q["$or"] = where
    if interests:
        q["interests"] = {"$in": interests}
    if genders:
        q["gender"] = {"$in": genders}
    if age_min or age_max:
        q["age"] = {**({"$gte": age_min} if age_min else {}), **({"$lte": age_max} if age_max else {})}
    if spenders:
        q["spender"] = True
    if retarget_owner:
        ids = [str(a["_id"]) async for a in db["feed_ads"].find({"created_by": retarget_owner}, {"_id": 1}).limit(200)]
        saw = set(await db["ad_events"].distinct("viewer", {"ad_id": {"$in": ids}, "type": "seen",
                                                           "at": {"$gte": now_utc() - timedelta(days=30)}}))
        tapped = set(await db["ad_events"].distinct("viewer", {"ad_id": {"$in": ids}, "type": "tap"}))
        q["_id"] = {"$in": [v for v in saw - tapped if v][:50000]}
    return await db["ad_viewers"].count_documents(q)


def _clean_list(values: list, n: int = 50) -> list:
    return sorted({v.strip() for v in values if isinstance(v, str) and v.strip()})[:n]


@router.post("/estimate")
async def estimate_audience(data: EstimateBody, current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Roughly how many people an ad's targeting reaches. Under MIN_AUDIENCE it's too narrow to run."""
    places, interests = tg.clean_places(data.places), tg.clean_interests(data.interests)
    n = await _estimate(db, countries=_clean_list(data.countries), places=places, interests=interests,
                        genders=sorted({g for g in data.genders if g in GENDERS}), age_min=data.age_min, age_max=data.age_max,
                        spenders=data.spenders, retarget_owner=current_user_id if data.retarget else None)
    too_narrow = bool(places or interests or data.spenders or data.retarget) and n < tg.MIN_AUDIENCE
    return {"people": None if too_narrow else (n // 10 * 10 if n >= 100 else n), "too_narrow": too_narrow, "min": tg.MIN_AUDIENCE}


@router.get("/places")
async def search_places(q: str = Query("", max_length=60), current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Countries, counties/states and cities to target, with how many people browse from each."""
    rows = await _place_rows(db)
    term = tg.norm(q)
    if term:
        hits = [r for r in rows if term in tg.norm(r["label"])]
        hits.sort(key=lambda r: (not tg.norm(r["label"]).startswith(term), -r["people"], r["label"]))
    else:
        hits = sorted((r for r in rows if r["people"]), key=lambda r: -r["people"])
    return {"places": hits[:25]}


async def _can_advertise(db, user_id: str) -> dict:
    user = await db["users"].find_one({"_id": ObjectId(user_id)}, {"created_at": 1, "age_verified": 1, "coin_balance": 1, "is_active": 1})
    if not user or user.get("is_active") is False:
        raise HTTPException(status_code=404, detail="Account not found.")
    created = user.get("created_at")
    if isinstance(created, str):
        try:
            created = datetime.fromisoformat(created.replace("Z", "+00:00"))
        except ValueError:
            created = None
    if isinstance(created, datetime) and created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    if not user.get("age_verified"):
        raise HTTPException(status_code=403, detail={"code": "age_required", "message": "Confirm you're 18+ to run ads."})
    if not created or now_utc() - created < timedelta(days=MIN_ACCOUNT_DAYS):
        raise HTTPException(status_code=403, detail={"code": "too_new", "message": f"Accounts can run ads after {MIN_ACCOUNT_DAYS} days."})
    return user


@router.get("/campaigns/rules")
async def campaign_rules(current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Prices and whether this account can advertise yet."""
    try:
        await _can_advertise(db, current_user_id)
        reason = None
    except HTTPException as e:
        reason = e.detail.get("message") if isinstance(e.detail, dict) else str(e.detail)
    return {"coins_per_1000": COINS_PER_1000, "min_budget": MIN_BUDGET, "ctas": sorted(MEMBER_CTAS),
            "business_per_1000": BUSINESS_PER_1000, "business_ctas": sorted(BUSINESS_CTAS),
            "interests": [{"id": k, "label": v["label"], "adult": v["adult"]} for k, v in tg.INTERESTS.items()],
            "surcharge_pct": tg.SURCHARGE_PCT, "min_audience": tg.MIN_AUDIENCE, "max_versions": MAX_VERSIONS,
            "can_advertise": reason is None, "reason": reason}


@router.post("/campaigns", status_code=201)
async def create_campaign(data: CampaignBody, current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """A member ad: the budget is held now, an admin reviews it, and it pays per view as it runs.
    Rejected, every coin comes back; stopped early, the unused coins come back."""
    await _can_advertise(db, current_user_id)
    title = data.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Write what your ad says.")
    business = data.target_type == "business"
    if data.cta not in (BUSINESS_CTAS if business else MEMBER_CTAS):
        raise HTTPException(status_code=400, detail="Pick one of the buttons.")
    if data.media_type not in AD_MEDIA_TYPES:
        raise HTTPException(status_code=400, detail="That media type isn't supported.")
    if data.age_min and data.age_max and data.age_min > data.age_max:
        raise HTTPException(status_code=400, detail="The youngest age has to be under the oldest.")
    from app.utils.contact_filter import contains_contact_info
    if contains_contact_info(title):
        raise HTTPException(status_code=400, detail="Ads can't carry phone numbers, emails or handles.")

    if data.target_type == "drop":
        if not data.drop_id or not ObjectId.is_valid(data.drop_id):
            raise HTTPException(status_code=400, detail="Pick one of your drops.")
        drop = await db["drops"].find_one({"_id": ObjectId(data.drop_id), "sender_id": current_user_id, "is_active": True})
        if not drop:
            raise HTTPException(status_code=400, detail="Pick one of your own live drops.")
        link_url = f"anonixx://drop/{data.drop_id}"
        media_url = data.media_url or drop.get("media_url") or (drop.get("images") or [None])[0]
        media_type = data.media_type if data.media_url else ("video" if drop.get("media_type") == "video" else "image") if media_url else "image"
        cover_url = data.cover_url or (drop.get("cover_url") if not data.media_url else None)
    elif data.target_type == "room":
        link_url = f"anonixx://room/{current_user_id}"
        media_url, media_type, cover_url = data.media_url, data.media_type, data.cover_url
    elif business:
        brand = (data.advertiser_name or "").strip()
        if not brand:
            raise HTTPException(status_code=400, detail="Add your business name.")
        if contains_contact_info(brand):
            raise HTTPException(status_code=400, detail="Your business name can't carry a number or handle.")
        if not data.media_url:
            raise HTTPException(status_code=400, detail="Add a photo or video of what you're selling.")
        link_url = _business_link(data.link_url)
        media_url, media_type, cover_url = data.media_url, data.media_type, data.cover_url
    else:
        raise HTTPException(status_code=400, detail="Promote a drop or your Room.")

    versions = []
    for v in data.variants[:MAX_VERSIONS - 1]:
        vt = (v.title or "").strip()
        if not vt and not v.media_url:
            continue
        if v.media_type not in AD_MEDIA_TYPES:
            raise HTTPException(status_code=400, detail="That media type isn't supported.")
        if vt and contains_contact_info(vt):
            raise HTTPException(status_code=400, detail="Ads can't carry phone numbers, emails or handles.")
        versions.append({"title": vt or title, "media_url": v.media_url, "cover_url": v.cover_url,
                         "media_type": v.media_type if v.media_url else None})
    texts = [title, data.advertiser_name if business else None, *(v["title"] for v in versions)]
    why = tg.text_problem(*texts)
    if why:
        raise HTTPException(status_code=400, detail=why)

    countries = _clean_list(data.countries)
    genders = sorted({g for g in data.genders if g in GENDERS})
    places, interests = tg.clean_places(data.places), tg.clean_interests(data.interests)
    hours_start, hours_end = tg.clean_hour(data.hours_start), tg.clean_hour(data.hours_end)
    if (hours_start is None) != (hours_end is None):
        raise HTTPException(status_code=400, detail="Pick both a start and an end hour.")
    adult = bool((set(interests) | set(tg.interests_in(*texts))) & tg.ADULT_INTERESTS)
    if places or interests or data.spenders or data.retarget:
        n = await _estimate(db, countries=countries, places=places, interests=interests, genders=genders,
                            age_min=data.age_min, age_max=data.age_max, spenders=data.spenders,
                            retarget_owner=current_user_id if data.retarget else None)
        if n < tg.MIN_AUDIENCE:
            raise HTTPException(status_code=400, detail="Too few people match. Add more places or interests.")
    flags = tg.text_flags(*texts) + (await tg.link_flags(link_url, _blocked_host) if business else []) + (["adult"] if adult else [])

    audiences = data.retarget or data.spenders or data.lookalike
    rate = tg.rate_for(BUSINESS_PER_1000 if business else COINS_PER_1000, tg.layers(places, interests, audiences))
    try:
        await debit_coins(db=db, user_id=current_user_id, amount=data.budget_coins, reason="feed_ad",
                          description=f"Ad budget, about {views_for(data.budget_coins, rate):,} views", meta={})
    except ValueError as e:
        if "Insufficient" in str(e):
            raise HTTPException(status_code=402, detail={"code": "coins_short", "cost": data.budget_coins,
                                                         "message": f"You need {data.budget_coins} coins for this budget."})
        raise HTTPException(status_code=404, detail="Account not found.")

    now = now_utc()
    doc = {
        "created_by": current_user_id, "ad_type": "sponsored", "status": "pending_review", "created_at": now,
        "title": title, "link_url": link_url, "media_url": media_url, "media_type": media_type, "cover_url": cover_url,
        "cta": data.cta, "target_type": data.target_type, "drop_id": data.drop_id if data.target_type == "drop" else None,
        "countries": countries, "genders": genders, "places": places, "interests": interests,
        "spenders": data.spenders, "retarget": data.retarget, "lookalike": data.lookalike,
        "goal": data.goal if data.goal in tg.GOALS else "reach", "hours_start": hours_start, "hours_end": hours_end,
        "variants": versions, "adult": adult, "review_flags": flags, "n_seen": 0, "n_tap": 0,
        "age_min": data.age_min, "age_max": data.age_max, "platforms": [],
        "coins_paid": data.budget_coins, "budget_coins": data.budget_coins, "rate": rate,
        "views_cap": views_for(data.budget_coins, rate), "views_billed": 0,
        "day_cap": views_for(data.daily_coins, rate) if data.daily_coins else None, "paused_until": None,
        "advertiser_name": data.advertiser_name.strip() if business else None,
        "advertiser_avatar": data.advertiser_avatar if business else None,
        "expires_at": None, "starts_at": None, "active": True,
    }
    res = await db["feed_ads"].insert_one(doc)
    return {"id": str(res.inserted_id), "status": "pending_review", "coins_held": data.budget_coins,
            "views": doc["views_cap"], "rate": rate}


def _mine(ad: dict, st: dict, labels: dict) -> dict:
    spent = coins_for(ad.get("views_billed") or 0, _rate(ad))
    t = _targeting(ad)
    t.pop("review_flags")
    return {
        **format_ad(ad), **t,
        "place_labels": {k: labels.get(k, k) for k in ad.get("places") or []}, "rate": _rate(ad),
        "target_type": ad.get("target_type"), "drop_id": ad.get("drop_id"),
        "budget_coins": ad.get("budget_coins") or ad.get("coins_paid") or 0,
        "spent_coins": min(spent, ad.get("budget_coins") or spent), "views_billed": ad.get("views_billed") or 0,
        "views_cap": ad.get("views_cap"), "active": ad.get("active", True) is not False,
        "views": st["seen"], "taps": st["tap"], "likes": st["like"],
        "tap_rate": round(st["tap"] / st["seen"] * 100, 1) if st["seen"] else 0.0,
    }


@router.get("/mine")
async def my_ads(current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    ads = await db["feed_ads"].find({"created_by": current_user_id, "ad_type": "sponsored"}).sort("created_at", -1).limit(50).to_list(50)
    stats = await _stats(db, [str(a["_id"]) for a in ads])
    labels = await _place_labels(db, sorted({k for a in ads for k in a.get("places") or []}))
    return {"ads": [_mine(a, stats[str(a["_id"])], labels) for a in ads]}


async def _report(db, ad: dict) -> dict:
    """Totals only: views and taps by area, and by version when the ad has more than one."""
    rows = await db["ad_events"].aggregate([
        {"$match": {"ad_id": str(ad["_id"]), "type": {"$in": ["seen", "tap"]}, "pl": {"$ne": None}}},
        {"$group": {"_id": {"p": "$pl", "t": "$type"}, "n": {"$sum": 1}}},
    ]).to_list(None)
    places: dict = {}
    for r in rows:
        row = places.setdefault(r["_id"]["p"], {"label": r["_id"]["p"], "views": 0, "taps": 0})
        row["views" if r["_id"]["t"] == "seen" else "taps"] += r["n"]
    stats = ad.get("vs") or {}
    versions = []
    for i, v in enumerate(_targeting(ad)["versions"]):
        st = stats.get(str(i)) or {}
        seen, taps = st.get("s", 0), st.get("t", 0)
        versions.append({"name": "ABC"[i], "title": (v.get("title") or "")[:80], "views": seen, "taps": taps,
                         "tap_rate": round(taps / seen * 100, 1) if seen else 0.0})
    return {"places": sorted(places.values(), key=lambda x: -x["views"])[:8],
            "versions": versions if len(versions) > 1 else [], "goal": ad.get("goal") or "reach"}


@router.get("/mine/{ad_id}/report")
async def my_ad_report(ad_id: str, current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    ad = await db["feed_ads"].find_one({"_id": _oid(ad_id), "created_by": current_user_id})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")
    return await _report(db, ad)


@router.get("/admin/{ad_id}/report")
async def admin_ad_report(ad_id: str, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    ad = await db["feed_ads"].find_one({"_id": _oid(ad_id)})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")
    return await _report(db, ad)


class MinePatch(BaseModel):
    active: bool


@router.patch("/mine/{ad_id}")
async def pause_my_ad(ad_id: str, data: MinePatch, current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    res = await db["feed_ads"].update_one(
        {"_id": _oid(ad_id), "created_by": current_user_id, "status": {"$in": ["approved", "pending_review"]}},
        {"$set": {"active": data.active}},
    )
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Ad not found")
    return {"id": ad_id, "active": data.active}


@router.post("/mine/{ad_id}/stop")
async def stop_my_ad(ad_id: str, current_user_id: str = Depends(get_current_user_id), db = Depends(get_database)):
    """Ends the ad for good and returns the coins it hadn't spent."""
    ad = await db["feed_ads"].find_one_and_update(
        {"_id": _oid(ad_id), "created_by": current_user_id, "status": {"$in": ["approved", "pending_review"]}},
        {"$set": {"status": "ended", "active": False, "ended_at": now_utc()}},
    )
    if not ad:
        raise HTTPException(status_code=404, detail="This ad has already ended.")
    budget = ad.get("budget_coins") or 0
    refund = max(0, budget - coins_for(ad.get("views_billed") or 0, _rate(ad))) if ad.get("views_cap") else 0
    if refund:
        await credit_coins(db=db, user_id=current_user_id, amount=refund, reason="feed_ad_refund",
                           description="Ad stopped, unused budget", meta={"ad_id": ad_id})
    return {"id": ad_id, "status": "ended", "refunded": refund}
