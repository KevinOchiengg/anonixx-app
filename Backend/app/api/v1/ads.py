"""Main-feed ads: Anonixx's "house" promos and "affiliate" offers (posted from the Post Studio), and
"paid" campaigns that advertisers buy in the Ads Manager (ad_manager.py), charged per person reached.

Matching: place, hours and platform filter; interests learned from what people do raise an ad's rank.
Adult interests are never stored on anyone: those offers, and any ad aimed at interests the viewer
hasn't shown, are `context_only` and the feed shows them only after a drop about the same thing.
Delivery samples each ad's tap rate so weak ads slow down by themselves. Totals only, never people."""
import logging
import random
from datetime import datetime, timezone, timedelta
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

from app.database import get_database
from app.dependencies import get_optional_user_id, require_super_admin
from app.utils import ad_targeting as tg, geoip, taste
from app.utils.audit import audit
from app.utils.coin_service import credit_coins
from app.utils.countries import NAME_BY_CODE, country_from_header
from app.utils.fingerprint import fingerprint_hash
from app.utils.search_lexicon import KENYA_COUNTIES

log = logging.getLogger(__name__)
router = APIRouter(prefix="/ads", tags=["Feed Ads"])

AD_MEDIA_TYPES = {"image", "video", "gif", "audio"}
AD_TYPES       = {"house", "affiliate"}        # made by Anonixx admins
FEED_TYPES     = AD_TYPES | {"paid"}
PLATFORMS      = {"web", "app"}
DAILY_CAP      = 3                    # times one person sees the same ad per day
WEEKLY_CAP     = 6                    # and per week, so nobody tires of it
PRIOR_MISSES   = 30                   # a new ad is assumed to get about 1 tap in 30 views
VIEWER_STALE   = timedelta(hours=6)   # how often a viewer's place and interests are re-read
ACTIVE_DAYS    = 30                   # who counts as "people" in estimates and place lists
EVENT_TYPES    = {"seen", "tap", "hide", "like", "unlike", "share"}
DEFAULT_CTA    = "Check it out"
CURRENCIES     = {"USD", "EUR", "GBP", "KES", "NGN", "ZAR", "UGX", "TZS", "GHS", "INR"}
MAX_EARNINGS_LOG = 100
# Shorteners hide where a link goes; the rest are common scam hosts.
BLOCKED_HOSTS  = {
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rb.gy", "shorturl.at",
    "tiny.cc", "rebrand.ly", "s.id", "v.gd", "linktr.ee", "grabify.link", "iplogger.org", "wa.me", "t.me",
}
# Affiliate short links that are known shops (Jumia's JForce links) are fine.
ALLOWED_SHORT  = {"jmia.io", "jforce.jumia.co.ke"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v):
    return v.isoformat() if isinstance(v, datetime) else None


def _aware(v):
    return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


def _blocked_host(host: str) -> bool:
    return host not in ALLOWED_SHORT and any(host == b or host.endswith("." + b) for b in BLOCKED_HOSTS)


def _taste_key(user_id: Optional[str], device_id: Optional[str]) -> Optional[str]:
    """The viewer key taste profiles use (as drops._viewer_key)."""
    if user_id:
        return user_id
    return f"device:{fingerprint_hash(device_id)}" if isinstance(device_id, str) and 8 <= len(device_id) <= 80 else None


def _viewer(user_id: Optional[str], device_id: Optional[str]) -> Optional[str]:
    if user_id:
        return f"u:{user_id}"
    if isinstance(device_id, str) and 8 <= len(device_id) <= 80:
        return f"d:{device_id}"
    return None


def _oid(ad_id: str) -> ObjectId:
    if not ObjectId.is_valid(ad_id):
        raise HTTPException(status_code=404, detail="Ad not found")
    return ObjectId(ad_id)


def _ad_interests(ad: dict) -> list:
    """What an ad is about: its chosen interests plus what its words say."""
    return sorted(set(ad.get("interests") or []) | set(tg.interests_in(ad.get("title"), ad.get("shop") or ad.get("advertiser_name"))))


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
    """The targeting an ad carries, for the admin editor."""
    return {
        "countries": ad.get("countries") or [], "places": ad.get("places") or [], "interests": ad.get("interests") or [],
        "hours_start": ad.get("hours_start"), "hours_end": ad.get("hours_end"),
    }


def format_ad(ad: dict) -> dict:
    return {
        "id":         str(ad["_id"]),
        "title":      ad["title"],
        "media_url":  ad.get("media_url"),
        "media_type": ad.get("media_type", "image"),
        "cover_url":  ad.get("cover_url"),
        "video_edit": ad.get("video_edit"),
        "sound":      ad.get("sound"),
        "link_url":   ad["link_url"],
        "cta":        ad.get("cta") or DEFAULT_CTA,
        "shop":       ad.get("shop"),
        "price":      ad.get("price"),
        "currency":   ad.get("currency") if ad.get("price") is not None else None,
        "advertiser_name":   ad.get("advertiser_name"),
        "advertiser_avatar": ad.get("advertiser_avatar"),
        "adult":      bool(ad.get("adult")),
        "ad_type":    ad.get("ad_type", "house"),
        "status":     ad.get("status", "approved"),
        "expires_at": _iso(ad.get("expires_at")),
        "created_at": ad["created_at"].isoformat(),
    }


async def ensure_indexes(db) -> None:
    await db["ad_viewers"].create_index("active_at", background=True)
    await db["ad_viewers"].create_index([("places", 1), ("active_at", -1)], background=True)
    await db["ad_events"].create_index("at", expireAfterSeconds=180 * 86400, background=True)
    await db["ad_events"].create_index([("ad_id", 1), ("type", 1)], background=True)
    await db["ad_events"].create_index([("viewer", 1), ("type", 1), ("at", -1)], background=True)
    await retire_member_ads(db)
    await forget_adult_interests(db)


async def forget_adult_interests(db) -> None:
    """Adult interests used to be learned per person; they're context-only now, so any kept are erased."""
    keys = [f"taste.ad:{i}" for i in tg.ADULT_INTERESTS]
    await db["user_affinities"].update_many({"$or": [{k: {"$exists": True}} for k in keys]}, {"$unset": {k: "" for k in keys}})
    await db["ad_viewers"].update_many({"interests": {"$in": sorted(tg.ADULT_INTERESTS)}},
                                       {"$pull": {"interests": {"$in": sorted(tg.ADULT_INTERESTS)}}})


async def retire_member_ads(db) -> None:
    """Members can't buy ads any more: every live or pending one ends and its unspent coins go back."""
    async for ad in db["feed_ads"].find({"ad_type": "sponsored", "status": {"$in": ["approved", "pending_review"]}}):
        won = await db["feed_ads"].find_one_and_update(
            {"_id": ad["_id"], "status": ad["status"]},
            {"$set": {"status": "ended", "active": False, "ended_at": now_utc()}},
        )
        if not won or not ad.get("created_by"):
            continue
        paid = ad.get("budget_coins") or ad.get("coins_paid") or 0
        rate = ad.get("rate") or 50
        spent = -(-(ad.get("views_billed") or 0) * rate // 1000) if ad.get("views_cap") and ad["status"] == "approved" else 0
        refund = max(0, paid - spent)
        if not refund:
            continue
        try:
            await credit_coins(db=db, user_id=ad["created_by"], amount=refund, reason="feed_ad_refund",
                               description="Ads closed, unused budget returned", meta={"ad_id": str(ad["_id"])})
            from app.api.v1.drops import send_push_notification
            await send_push_notification(ad["created_by"], "Coins returned",
                                         f"Ads are closed. {refund} coins are back in your balance.", db)
        except Exception as exc:
            log.warning("Ad refund failed for %s: %s", ad["_id"], exc)


async def _viewer_profile(db, request: Request, viewer: str, user_id: Optional[str], device_id: Optional[str],
                          me: dict, header_country: Optional[str], tz: Optional[str], platform: Optional[str]) -> dict:
    """Where the viewer is and the everyday interests they've shown, re-read every few hours.
    Adult interests are never kept. Used to match ads and list places; never shown to anyone."""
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
    interests = [i for i in tg.viewer_interests(await taste.load(db, _taste_key(user_id, device_id))) if i not in tg.ADULT_INTERESTS]
    if region_key:
        where = {"region_key": region_key, "region_label": tg.clean_label(place[1]),
                 "city_key": city_key, "city_label": tg.clean_label(place[2]) if city_key else None}
    else:
        where = {k: doc.get(k) for k in ("region_key", "region_label", "city_key", "city_label")}
    fresh = {
        "uid": user_id, "country": country, **where,
        "places": [k for k in (where["region_key"], where["city_key"]) if k],
        "tz": tz or doc.get("tz"), "platform": platform or doc.get("platform"),
        "interests": interests, "active_at": now, "refreshed_at": now,
    }
    await db["ad_viewers"].update_one(
        {"_id": viewer}, {"$set": fresh, "$unset": {"gender": "", "age": "", "spender": ""}}, upsert=True)
    return {"_id": viewer, **fresh}


def _sample(taps: int, seen: int) -> float:
    return random.betavariate(taps + 1, max(seen - taps, 0) + PRIOR_MISSES)


def _rank(ad: dict, interests: set, seen_today: set) -> float:
    seen, taps = ad.get("n_seen") or 0, ad.get("n_tap") or 0
    score = 0.01 + 0.4 * _sample(taps, seen) + random.random() * 0.01
    if seen >= 400 and taps / seen < 0.003:
        score *= 0.3                                        # nobody taps it: slow it down
    score *= 1 + 0.25 * len(set(ad.get("interests") or []) & interests)
    if str(ad["_id"]) not in seen_today:
        score *= 1.2
    if ad.get("ad_type") == "paid":
        score *= 1.5                                        # advertisers paid for these views
    return score


@router.get("/active")
async def list_active_ads(
    request: Request,
    limit: int = Query(20, ge=1, le=30),
    platform: Optional[str] = Query(None),
    adult_ok: bool = Query(False),
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    x_country: Optional[str] = Header(None, alias="X-Country"),
    x_tz: Optional[str] = Header(None, alias="X-Tz"),
    db = Depends(get_database),
):
    """Ads for this viewer, best first: live, for their platform, place and hour, adult only when
    they're a verified adult, none hidden or already seen too often. Each carries its `interests`;
    `context_only` ones belong after a drop about one of them."""
    now = now_utc()
    if current_user_id:
        from app.api.v1.drops import is_premium_user_id
        if await is_premium_user_id(current_user_id, db):
            return {"ads": []}

    me: dict = {}
    if current_user_id and ObjectId.is_valid(current_user_id):
        me = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"location_country": 1}) or {}
    header_country = country_from_header(x_country)
    viewer = _viewer(current_user_id, x_device_id)
    tz = x_tz if isinstance(x_tz, str) and tg.local_hour(x_tz) is not None else None
    prof = await _viewer_profile(db, request, viewer, current_user_id, x_device_id, me, header_country, tz,
                                 platform if platform in PLATFORMS else None) if viewer else {}
    country = prof.get("country") or header_country or me.get("location_country")
    places = prof.get("places") or []
    interests = set(prof.get("interests") or [])

    location = [{"$and": [{"$or": [{"countries": {"$exists": False}}, {"countries": []}]},
                          {"$or": [{"places": {"$exists": False}}, {"places": []}]}]}]
    if country:
        location.append({"countries": country})
    if places:
        location.append({"places": {"$in": places}})
    query: dict = {
        "status": "approved",
        "ad_type": {"$in": sorted(FEED_TYPES)},
        "active": {"$ne": False},
        "$and": [
            {"$or": [{"expires_at": None}, {"expires_at": {"$gt": now}}]},
            {"$or": [{"starts_at": None}, {"starts_at": {"$lte": now}}]},
            {"$or": location},
        ],
    }
    if platform in PLATFORMS:
        query["$and"].append({"$or": [{"platforms": {"$exists": False}}, {"platforms": []}, {"platforms": platform}]})
    if not adult_ok:
        query["adult"] = {"$ne": True}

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

    candidates = await db["feed_ads"].find(query).sort("created_at", -1).limit(80).to_list(80)
    hour = tg.local_hour(tz or prof.get("tz") or tg.COUNTRY_TZ.get(country))
    ranked = [(_rank(ad, interests, seen_today), ad) for ad in candidates
              if tg.in_hours(ad.get("hours_start"), ad.get("hours_end"), hour)]
    ranked.sort(key=lambda r: -r[0])
    return {"ads": await _for_feed(db, [a for _, a in ranked[:limit]], viewer, interests)}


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


async def _for_feed(db, ads: list, viewer: Optional[str], interests: set) -> list:
    """Feed ads like drops: likes, comments and shares, plus what they're about."""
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

    out = []
    for a, tid in zip(ads, thread_ids):
        aid, about = str(a["_id"]), _ad_interests(a)
        out.append({
            **format_ad(a),
            "variant":        None,
            "advertiser_name": "Anonixx" if a.get("ad_type") == "affiliate" else a.get("advertiser_name") or "Anonixx",
            "advertiser_avatar": None if a.get("ad_type") == "affiliate" else a.get("advertiser_avatar"),
            "interests":      about,
            "context_only":   bool(a.get("adult")) or (bool(about) and not set(about) & interests),
            "thread_id":      tid,
            "likes_count":    counts.get((aid, "like"), 0),
            "comments_count": threads.get(tid, 0),
            "shares_count":   counts.get((aid, "share"), 0),
            "liked":          aid in liked,
        })
    return out


class AdEvent(BaseModel):
    type: str
    variant: Optional[int] = None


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
    await _log_event(db, ad_id, viewer, data.type, _taste_key(current_user_id, x_device_id))
    return None


async def _bill_view(db, ad_id: str, viewer: Optional[str]) -> None:
    """A paid campaign is charged once per person per day. When its budget is used up it finishes."""
    ad = await db["feed_ads"].find_one({"_id": ObjectId(ad_id), "ad_type": "paid", "status": "approved"}, {"views_cap": 1, "created_by": 1})
    if not ad:
        return
    if viewer and await db["ad_events"].count_documents(
        {"ad_id": ad_id, "viewer": viewer, "type": "seen", "at": {"$gte": now_utc() - timedelta(days=1)}}, limit=1,
    ):
        return
    done = await db["feed_ads"].find_one_and_update(
        {"_id": ad["_id"], "status": "approved"}, {"$inc": {"views_billed": 1}}, return_document=ReturnDocument.AFTER,
    )
    if done and (done.get("views_billed") or 0) >= (done.get("views_cap") or 0):
        await db["feed_ads"].update_one({"_id": ad["_id"], "status": "approved"}, {"$set": {"status": "finished", "ended_at": now_utc()}})
        from app.api.v1.drops import send_push_notification
        await send_push_notification(ad["created_by"], "Campaign finished", "Your budget is used up. See the results in Ads Manager.", db)


async def _log_event(db, ad_id: str, viewer: Optional[str], kind: str, taste_key: Optional[str]) -> None:
    """Stores the event with the viewer's area (for totals by place), keeps the ad's counters for
    delivery, and lets taps and hides teach the viewer's everyday interests."""
    doc = {"ad_id": ad_id, "viewer": viewer, "type": kind, "at": now_utc()}
    if kind in ("seen", "tap"):
        prof = await db["ad_viewers"].find_one({"_id": viewer}, {"region_label": 1, "country": 1}) if viewer else None
        if prof:
            doc["pl"] = ", ".join(x for x in (prof.get("region_label"), prof.get("country")) if x) or None
        await db["feed_ads"].update_one({"_id": ObjectId(ad_id)}, {"$inc": {"n_seen" if kind == "seen" else "n_tap": 1}})
    await db["ad_events"].insert_one(doc)
    if kind in ("tap", "hide") and taste_key:
        ad = await db["feed_ads"].find_one({"_id": ObjectId(ad_id)}, {"interests": 1, "title": 1, "shop": 1, "advertiser_name": 1})
        if ad:
            learn = [f"ad:{i}" for i in _ad_interests(ad) if i not in tg.ADULT_INTERESTS]
            if learn:
                await taste.bump(db, taste_key, learn, 3 if kind == "tap" else -2)


@router.get("/{ad_id}/go", include_in_schema=False)
async def open_ad(
    ad_id: str,
    v: Optional[str] = Query(None, max_length=80),
    c: Optional[str] = Query(None, max_length=1),
    d: Optional[str] = Query(None, max_length=24),
    db = Depends(get_database),
):
    """The ad's tracking link: counts the tap, then sends the viewer on to the shop.
    The feed counts its own taps first (with the viewer) and passes c=0. d = the drop the offer sat on."""
    ad = await db["feed_ads"].find_one({"_id": _oid(ad_id)}, {"link_url": 1})
    url = (ad or {}).get("link_url") or ""
    if not url.startswith(("https://", "http://")):
        raise HTTPException(status_code=404, detail="Ad not found")
    if c != "0":
        viewer = f"d:{v}" if v and 8 <= len(v) <= 80 else None
        await _log_event(db, ad_id, viewer, "tap", _taste_key(None, v) if viewer else None)
    if d and ObjectId.is_valid(d):
        await db["drops"].update_one({"_id": ObjectId(d), "offer_id": ad_id}, {"$inc": {"offer_taps": 1}})
    return RedirectResponse(url, status_code=302)


# ==================== ADMIN ====================

class AdminAdBody(BaseModel):
    title:      str = Field(..., max_length=900)
    link_url:   str = Field(..., max_length=2000)
    ad_type:    str = "house"
    media_url:  Optional[str] = None
    media_type: str = "image"
    cover_url:  Optional[str] = None
    video_edit: Optional[dict] = None
    sound_id:   Optional[str] = None
    sound_start: float = 0
    sound_volume: float = 1
    sound_mute_original: bool = False
    cta:        Optional[str] = Field(None, max_length=40)
    shop:       Optional[str] = Field(None, max_length=40)
    price:      Optional[float] = Field(None, ge=0, le=100_000_000)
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
    commission_pct: Optional[float] = Field(None, ge=0, le=100)
    currency:   Optional[str] = Field(None, max_length=3)
    # What the merchant lets us say about it (captions may use only these) and their posting rules.
    approved_claims: Optional[list[str]] = None
    merchant_rules: Optional[str] = Field(None, max_length=1000)


class AdminAdPatch(BaseModel):
    title:      Optional[str] = Field(None, max_length=900)
    link_url:   Optional[str] = Field(None, max_length=2000)
    media_url:  Optional[str] = None
    media_type: Optional[str] = None
    cover_url:  Optional[str] = None
    cta:        Optional[str] = Field(None, max_length=40)
    shop:       Optional[str] = Field(None, max_length=40)
    price:      Optional[float] = Field(None, ge=0, le=100_000_000)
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
    commission_pct: Optional[float] = Field(None, ge=0, le=100)
    currency:   Optional[str] = Field(None, max_length=3)
    # What the merchant lets us say about it (captions may use only these) and their posting rules.
    approved_claims: Optional[list[str]] = None
    merchant_rules: Optional[str] = Field(None, max_length=1000)


def _shop_link(url: str) -> str:
    """Affiliate links go straight to the shop: https, no shorteners or chat links."""
    from urllib.parse import urlparse
    try:
        u = urlparse(url)
    except ValueError:
        u = None
    host = (u.hostname or "").lower().removeprefix("www.") if u else ""
    if not u or u.scheme != "https" or "." not in host or u.username or u.password:
        raise HTTPException(status_code=400, detail="Use the full https:// link from the affiliate program.")
    if _blocked_host(host):
        raise HTTPException(status_code=400, detail="Use the shop's own link, not a short link or chat.")
    return url


def _clean_ad(fields: dict, affiliate: bool = False) -> dict:
    out = dict(fields)
    if "title" in out:
        out["title"] = (out["title"] or "").strip()
        if not out["title"]:
            raise HTTPException(status_code=400, detail="Write the ad's caption.")
        if tg.text_problem(out["title"], out.get("advertiser_name")):
            raise HTTPException(status_code=400, detail="This ad can't run on Anonixx.")
    if "link_url" in out:
        url = (out["link_url"] or "").strip()
        if not url.startswith(("https://", "http://", "anonixx://")):
            raise HTTPException(status_code=400, detail="The link has to start with https://")
        out["link_url"] = _shop_link(url) if affiliate else url
    if out.get("media_type") is not None and out["media_type"] not in AD_MEDIA_TYPES:
        raise HTTPException(status_code=400, detail=f"media_type must be one of: {', '.join(sorted(AD_MEDIA_TYPES))}")
    if out.get("platforms") is not None:
        out["platforms"] = sorted({p for p in out["platforms"] if p in PLATFORMS})
    if out.get("countries") is not None:
        out["countries"] = sorted({c.strip() for c in out["countries"] if isinstance(c, str) and c.strip()})[:50]
    if out.get("places") is not None:
        out["places"] = tg.clean_places(out["places"])
    if out.get("approved_claims") is not None:
        out["approved_claims"] = [c.strip()[:200] for c in out["approved_claims"] if isinstance(c, str) and c.strip()][:12]
        if any(tg.text_problem(c, None) for c in out["approved_claims"]):
            raise HTTPException(status_code=400, detail="One of the approved claims can't run on Anonixx.")
    if out.get("interests") is not None:
        out["interests"] = tg.clean_interests(out["interests"])
        if set(out["interests"]) & tg.ADULT_INTERESTS:
            out["adult"] = True
    for k in ("cta", "shop", "advertiser_name", "advertiser_avatar"):
        if k in out:
            out[k] = (out[k] or "").strip() or None
    if "currency" in out:
        cur = (out["currency"] or "").upper()
        out["currency"] = cur if cur in CURRENCIES else None
    for k in ("starts_at", "ends_at"):
        v = out.get(k)
        if isinstance(v, datetime) and v.tzinfo is None:
            out[k] = v.replace(tzinfo=timezone.utc)
    if "ends_at" in out:
        out["expires_at"] = out.pop("ends_at")
    return out


def _adult_words(doc: dict) -> bool:
    """Any ad whose words are about sex runs only for verified adults, next to matching drops."""
    return bool(set(tg.interests_in(doc.get("title"), doc.get("shop") or doc.get("advertiser_name"))) & tg.ADULT_INTERESTS)


async def _media_extras(db, data: AdminAdBody) -> dict:
    """The Studio edit (trim, text, captions, level) and the track, checked like a drop's."""
    from app.api.v1.drops import VideoEditInput, clean_video_edit, own_file
    from app.utils import sound_match
    out: dict = {}
    if data.video_edit and data.media_type == "video":
        if not data.media_url or not own_file(data.media_url):
            raise HTTPException(status_code=400, detail="Upload the video first.")
        try:
            edit = VideoEditInput(**data.video_edit)
        except Exception:
            raise HTTPException(status_code=400, detail="That video edit isn't valid.")
        out["video_edit"] = clean_video_edit(edit)
    if data.sound_id:
        doc = await db["sounds"].find_one({"_id": ObjectId(data.sound_id), "active": True}) if ObjectId.is_valid(data.sound_id) else None
        if not doc:
            raise HTTPException(status_code=400, detail="That sound isn't available any more. Pick another.")
        out["sound"] = sound_match.as_drop_sound(doc, auto=False, mute_original=data.sound_mute_original and data.media_type == "video",
                                                 start=data.sound_start, volume=data.sound_volume)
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


@router.get("/admin/interests")
async def list_interests(admin_id: str = Depends(require_super_admin)):
    return {"interests": [{"id": k, "label": v["label"], "adult": v["adult"]} for k, v in tg.INTERESTS.items()],
            "currencies": sorted(CURRENCIES)}


@router.get("/admin/all")
async def list_all_ads(admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Every Anonixx ad with its numbers: views, taps, tap rate, likes, hides and, for affiliate
    offers, what they've earned per 1,000 views."""
    ads = await db["feed_ads"].find({"ad_type": {"$in": sorted(AD_TYPES)}}).sort("created_at", -1).limit(200).to_list(200)
    stats = await _stats(db, [str(a["_id"]) for a in ads])
    tids = [ObjectId(a["thread_id"]) for a in ads if ObjectId.is_valid(a.get("thread_id") or "")]
    comments = {str(d["_id"]): d.get("thread_count", 0) async for d in db["drops"].find({"_id": {"$in": tids}}, {"thread_count": 1})} if tids else {}
    now = now_utc()
    labels = await _place_labels(db, sorted({k for a in ads for k in a.get("places") or []}))
    out = []
    for a in ads:
        st = stats[str(a["_id"])]
        exp = _aware(a.get("expires_at"))
        earned = round(float(a.get("earned") or 0), 2)
        out.append({
            **format_ad(a),
            **_targeting(a),
            "place_labels": {k: labels[k] for k in a.get("places") or []},
            "platforms": a.get("platforms") or [],
            "starts_at": _iso(a.get("starts_at")),
            "active":    a.get("active", True) is not False,
            "ended":     bool(exp and exp <= now),
            "views": st["seen"], "taps": st["tap"], "likes": st["like"], "hides": st["hide"], "shares": st["share"],
            "comments": comments.get(a.get("thread_id"), 0),
            "tap_rate": round(st["tap"] / st["seen"] * 100, 1) if st["seen"] else 0.0,
            "commission_pct": a.get("commission_pct"), "currency": a.get("currency") or "USD",
            "approved_claims": a.get("approved_claims") or [], "merchant_rules": a.get("merchant_rules") or "",
            "earned": earned, "per_1000": round(earned / st["seen"] * 1000, 2) if st["seen"] else 0.0,
        })
    return {"ads": out}


@router.post("/admin", status_code=201)
async def create_admin_ad(data: AdminAdBody, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    ad_type = data.ad_type if data.ad_type in AD_TYPES else "house"
    affiliate = ad_type == "affiliate"
    extras = await _media_extras(db, data)
    fields = data.model_dump(exclude={"video_edit", "sound_id", "sound_start", "sound_volume", "sound_mute_original", "ad_type"})
    doc = _clean_ad(fields, affiliate)
    if affiliate:
        if not (doc.get("shop") or doc.get("advertiser_name")):
            raise HTTPException(status_code=400, detail="Add the shop's name.")
        if not doc.get("media_url"):
            raise HTTPException(status_code=400, detail="Add a photo or video.")
    if _adult_words(doc):
        doc["adult"] = True
    doc.update({**extras, "created_by": admin_id, "ad_type": ad_type, "status": "approved", "created_at": now_utc(),
                "n_seen": 0, "n_tap": 0, "earned": 0})
    res = await db["feed_ads"].insert_one(doc)
    await audit(db, admin_id, "ad.create", "ad", str(res.inserted_id))
    return {"id": str(res.inserted_id)}


@router.patch("/admin/{ad_id}")
async def edit_admin_ad(ad_id: str, data: AdminAdPatch, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    ad = await db["feed_ads"].find_one({"_id": _oid(ad_id), "ad_type": {"$in": sorted(AD_TYPES)}}, {"ad_type": 1})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")
    fields = _clean_ad(data.model_dump(exclude_unset=True), ad.get("ad_type") == "affiliate")
    if "title" in fields and _adult_words(fields):
        fields["adult"] = True
    if fields:
        await db["feed_ads"].update_one({"_id": ad["_id"]}, {"$set": fields})
        await audit(db, admin_id, "ad.edit", "ad", ad_id)
    return {"id": ad_id}


class EarningBody(BaseModel):
    amount: float = Field(..., gt=-1_000_000, lt=1_000_000)
    note:   Optional[str] = Field(None, max_length=120)


@router.post("/admin/{ad_id}/earnings")
async def add_earning(ad_id: str, data: EarningBody, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Commission the affiliate network reported for this offer (a negative amount corrects one)."""
    entry = {"amount": round(data.amount, 2), "note": (data.note or "").strip() or None, "at": now_utc(), "by": admin_id}
    ad = await db["feed_ads"].find_one_and_update(
        {"_id": _oid(ad_id), "ad_type": "affiliate"},
        {"$inc": {"earned": entry["amount"]}, "$push": {"earnings_log": {"$each": [entry], "$slice": -MAX_EARNINGS_LOG}}},
        return_document=ReturnDocument.AFTER,
    )
    if not ad:
        raise HTTPException(status_code=404, detail="Offer not found")
    await audit(db, admin_id, "ad.earning", "ad", ad_id)
    return {"id": ad_id, "earned": round(float(ad.get("earned") or 0), 2)}


@router.delete("/admin/{ad_id}")
async def delete_admin_ad(ad_id: str, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    ad = await db["feed_ads"].find_one_and_delete({"_id": _oid(ad_id), "ad_type": {"$in": sorted(AD_TYPES)}})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")
    if ad.get("thread_id") and ObjectId.is_valid(ad["thread_id"]):
        await db["drops"].delete_one({"_id": ObjectId(ad["thread_id"]), "kind": "ad_thread"})
        await db["drop_threads"].delete_many({"drop_id": ad["thread_id"]})
    await audit(db, admin_id, "ad.delete", "ad", ad_id)
    return {"id": ad_id, "deleted": True}


@router.get("/admin/{ad_id}/report")
async def admin_ad_report(ad_id: str, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Totals only: views and taps by area."""
    ad = await db["feed_ads"].find_one({"_id": _oid(ad_id)}, {"_id": 1})
    if not ad:
        raise HTTPException(status_code=404, detail="Ad not found")
    rows = await db["ad_events"].aggregate([
        {"$match": {"ad_id": ad_id, "type": {"$in": ["seen", "tap"]}, "pl": {"$ne": None}}},
        {"$group": {"_id": {"p": "$pl", "t": "$type"}, "n": {"$sum": 1}}},
    ]).to_list(None)
    places: dict = {}
    for r in rows:
        row = places.setdefault(r["_id"]["p"], {"label": r["_id"]["p"], "views": 0, "taps": 0})
        row["views" if r["_id"]["t"] == "seen" else "taps"] += r["n"]
    return {"places": sorted(places.values(), key=lambda x: -x["views"])[:8], "versions": [], "goal": "reach"}


class EstimateBody(BaseModel):
    countries: list[str] = []
    places:    list[str] = []
    interests: list[str] = []


@router.post("/estimate")
async def estimate_audience(data: EstimateBody, admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Roughly how many people active lately an ad's place targeting reaches."""
    q: dict = {"active_at": {"$gte": now_utc() - timedelta(days=ACTIVE_DAYS)}}
    countries = sorted({c.strip() for c in data.countries if isinstance(c, str) and c.strip()})[:50]
    places = tg.clean_places(data.places)
    where = ([{"country": {"$in": countries}}] if countries else []) + ([{"places": {"$in": places}}] if places else [])
    if where:
        q["$or"] = where
    n = await db["ad_viewers"].count_documents(q)
    return {"people": n // 10 * 10 if n >= 100 else n, "too_narrow": False, "min": tg.MIN_AUDIENCE}


@router.get("/places")
async def search_places(q: str = Query("", max_length=60), admin_id: str = Depends(require_super_admin), db = Depends(get_database)):
    """Countries, counties/states and cities to target, with how many people browse from each."""
    rows = await _place_rows(db)
    term = tg.norm(q)
    if term:
        hits = [r for r in rows if term in tg.norm(r["label"])]
        hits.sort(key=lambda r: (not tg.norm(r["label"]).startswith(term), -r["people"], r["label"]))
    else:
        hits = sorted((r for r in rows if r["people"]), key=lambda r: -r["people"])
    return {"places": hits[:25]}
