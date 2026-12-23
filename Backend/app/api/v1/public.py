"""Public read API for the website (no login). Only `general` posts."""
import asyncio
import re
import time
from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Query

from app.database import get_database
from app.api.v1.drops import (
    batch_format_drops, live_filter, _viewer_key, _none_list, _none_value, _seen_drop_ids, _fetch_for_you, _recycled_page, RECYCLE_PREFIX,
)
from app.utils import ranker, taste
from app.utils.content_mode import SAFE_FILTER
from app.utils.search_safety import fold
from app.utils.feed_mix import not_promoted, first_page_extras, apply_first_page_extras
from app.tasks import scheduled_publisher
from app.utils.countries import country_from_header

router = APIRouter(prefix="/public", tags=["Public"])

SITEMAP_PAGE_SIZE = 5000
# Short text-only drops with no likes or replies are thin pages: left out of the sitemap (the web page
# marks them noindex too). Mirrors THIN_DROP_CHARS in Web/lib/api.ts.
THIN_DROP_CHARS = 80
_NOT_THIN = {"$or": [
    {"$expr": {"$gte": [{"$strLenCP": {"$trim": {"input": {"$ifNull": ["$confession", ""]}}}}, THIN_DROP_CHARS]}},
    {"media_type": {"$in": ["image", "video", "gif"]}},   # the photo or video is the content
    {"likes_count": {"$gte": 1}},
    {"thread_count": {"$gte": 1}},
]}
_LIVE = {"is_active": True, "moderation_status": "visible"}

# A brand-new guest's first feed page, kept briefly so a rush of new visitors doesn't each wait on
# the database. Keyed by (country, time zone, ranker on, limit).
NEWCOMER_CACHE_S = 30
NEWCOMER_CACHE_MAX = 256
_newcomer_cache: dict = {}


def _public_post(post: dict) -> dict:
    # Guests never see per-viewer state.
    for k in ("is_liked", "is_saved", "is_own_post", "user_id"):
        post.pop(k, None)
    return post


@router.get("/feed")
async def public_feed(
    cursor: Optional[str] = Query(None),
    limit: int = Query(10, ge=1, le=20),
    like: Optional[str] = Query(None, max_length=24),
    x_country: Optional[str] = Header(None, alias="X-Country"),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    x_tz: Optional[str] = Header(None, alias="X-Tz"),
    db = Depends(get_database),
):
    scheduled_publisher.nudge(db)
    now = datetime.now(timezone.utc)
    query: dict = {**_LIVE, **SAFE_FILTER, **live_filter(now)}   # finished "tonight" hookups drop out
    stream = {"$and": [query, not_promoted(now)]}
    country = country_from_header(x_country)

    # A guest with a device id gets the same feed as a member: nothing they've seen comes back,
    # and it leans toward what they watch (drops.py, utils/taste.py).
    viewer_key = _viewer_key(None, x_device_id)
    ranked = ranker.enabled(viewer_key)
    recycling = bool(cursor and cursor.startswith(RECYCLE_PREFIX))
    seed_id = like if like and not cursor else None
    viewer_taste, seen, seed = await asyncio.gather(
        taste.load(db, viewer_key),
        _seen_drop_ids(db, viewer_key) if viewer_key and not recycling else _none_list(),
        taste.seed_drop(db, seed_id, SAFE_FILTER),
    )
    # Arrived on a shared drop: what follows leans towards drops like it.
    if seed_id:
        viewer_taste = taste.with_seed(viewer_taste, seed)
        seen = [*seen, ObjectId(seed_id)] if ObjectId.is_valid(seed_id) else seen

    # A brand-new guest's first page is the same for everyone in their country and time zone.
    newcomer = not cursor and not seen and not seed_id
    cache_key = (country, x_tz, ranked, limit) if newcomer and not viewer_taste else None
    if cache_key and (hit := _newcomer_cache.get(cache_key)) and hit[0] > time.monotonic():
        return hit[1]

    day = await ranker.day_context(db, x_tz, country)

    async def main_page():
        if recycling:
            return await _recycled_page(db, viewer_key, stream, limit, cursor)
        fresh = {"$and": [stream, {"_id": {"$nin": seen}}]} if seen else stream
        page, next_cursor, has_more = await _fetch_for_you(
            db, fresh, limit, cursor, country, viewer_taste, ranked,
            day if ranked else None,
        )
        if not has_more and seen:
            if page:
                return page, RECYCLE_PREFIX, True
            return await _recycled_page(db, viewer_key, stream, limit, RECYCLE_PREFIX)
        return page, next_cursor, has_more

    # First page: pinned/boosted drops, and for a newcomer a rotating few of the best recent
    # ones, so their first look is strong content, not just the latest post. Read alongside the page.
    (page, next_cursor, has_more), extras = await asyncio.gather(
        main_page(),
        first_page_extras(
            db, stream_query=stream, pool_query=query, opener_query=query, now=now, day=day, country=country,
            showcase=newcomer, opener=newcomer,
        ) if not cursor else _none_value(),
    )
    if extras:
        page = apply_first_page_extras(page, extras)

    posts = [_public_post(p) for p in await batch_format_drops(page, None, db)]
    body = {"posts": posts, "next_cursor": next_cursor, "has_more": has_more}
    if cache_key:
        if len(_newcomer_cache) >= NEWCOMER_CACHE_MAX:
            _newcomer_cache.clear()
        _newcomer_cache[cache_key] = (time.monotonic() + NEWCOMER_CACHE_S, body)
    return body



@router.get("/drops/{drop_id}")
async def public_drop(drop_id: str, db = Depends(get_database)):
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(status_code=404, detail="Drop not found")
    drop = await db["drops"].find_one({"_id": ObjectId(drop_id), **_LIVE})
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")
    if drop.get("sensitivity") == "mature":
        # The page renders a sign-in / 18+ gate and is marked noindex.
        return {"restricted": True, "id": drop_id}
    formatted = await batch_format_drops([drop], None, db)
    if not formatted:
        raise HTTPException(status_code=404, detail="Drop not found")
    return {"restricted": False, "post": _public_post(formatted[0])}


@router.get("/sitemap")
async def public_sitemap(page: int = Query(0, ge=0), db = Depends(get_database)):
    # Hookups stay out of search: they carry a place and an age.
    query = {"$and": [{**_LIVE, **SAFE_FILTER, "kind": {"$ne": "hookup"}}, _NOT_THIN]}
    total = await db["drops"].count_documents(query)
    rows = await db["drops"].find(query, {"_id": 1, "created_at": 1}) \
        .sort([("created_at", -1), ("_id", -1)]) \
        .skip(page * SITEMAP_PAGE_SIZE).limit(SITEMAP_PAGE_SIZE).to_list(None)
    return {
        "total": total,
        "pages": max(1, -(-total // SITEMAP_PAGE_SIZE)),
        "items": [
            # Mongo hands back naive UTC datetimes; sitemaps need the zone spelled out.
            {"id": str(r["_id"]), "lastmod": r["created_at"].replace(tzinfo=timezone.utc).isoformat()}
            for r in rows if r.get("created_at")
        ],
    }


TOPIC_PAGE_MIN = 3


@router.get("/topics")
async def public_topics(db = Depends(get_database)):
    """Moods and topics with enough safe drops to make a page (for the sitemap)."""
    from app.utils.search_lexicon import MOODS, STORY_TOPICS, TOPIC_LABELS
    out = []
    for t in (*MOODS, *STORY_TOPICS):
        n = await db["drops"].count_documents(
            {**_LIVE, **SAFE_FILTER, "kind": {"$ne": "hookup"}, "topics": t}, limit=TOPIC_PAGE_MIN,
        )
        if n >= TOPIC_PAGE_MIN:
            out.append({"id": t, "label": TOPIC_LABELS[t]})
    return {"topics": out}


@router.get("/topics/{topic}")
async def public_topic(topic: str, db = Depends(get_database)):
    """A public page of safe confessions for one mood or topic. Never mature, never hookups."""
    from app.utils.search_lexicon import STORY_TAGS, TOPIC_LABELS
    from app.utils.search_engine import engagement
    if topic not in STORY_TAGS:
        raise HTTPException(status_code=404, detail="Topic not found")
    docs = await db["drops"].find(
        {**_LIVE, **SAFE_FILTER, "kind": {"$ne": "hookup"}, "topics": topic, **_NOT_THIN},
    ).sort("created_at", -1).limit(120).to_list(120)
    docs.sort(key=lambda d: -engagement(d))
    posts = [_public_post(p) for p in await batch_format_drops(docs[:30], None, db)]
    return {"topic": topic, "label": TOPIC_LABELS[topic], "posts": posts}


_SAFE_CONFESSION = {**_LIVE, **SAFE_FILTER, "kind": {"$ne": "hookup"}}
PLACE_PAGE_MIN = 5
PLACES = {
    "nairobi": "Nairobi", "mombasa": "Mombasa", "kisumu": "Kisumu", "nakuru": "Nakuru", "eldoret": "Eldoret",
    "thika": "Thika", "lagos": "Lagos", "abuja": "Abuja", "accra": "Accra", "kampala": "Kampala",
    "dar-es-salaam": "Dar es Salaam", "kigali": "Kigali", "johannesburg": "Johannesburg", "cape-town": "Cape Town",
    "london": "London", "new-york": "New York", "dubai": "Dubai",
}


def _place_query(name: str) -> dict:
    word = {"$regex": rf"\b{re.escape(name)}\b", "$options": "i"}
    return {"$and": [_SAFE_CONFESSION, _NOT_THIN, {"$or": [
        {"confession": word}, {"location_detail.county": name}, {"location_detail.sub_county": name},
    ]}]}


# Showcase lists (Confessions, places) are what Google and new visitors see first, so they hold a
# higher bar than the feed: no explicit words the 18+ filter missed, no shouting adverts, no
# members advertising "Anonixx" itself, no repeats.
_SHOWCASE_BLOCK = re.compile(
    r"\b(?:f[uv]c?k\w*|fck\w*|fuk\w*|dicks?|cocks?|puss(?:y|ies)|boobs?|tits?|nudes?|naked|horny|sexy?|"
    r"porn\w*|blowjobs?|shemales?|cum|cumming|orgasms?|onlyfans|xxx|kuma|mboo|kutomba\w*|"
    r"wanna have (?:some )?fun|hmu|dm me|inbox me)\b"
)


def _showcase_ok(drop: dict) -> bool:
    text = drop.get("confession") or ""
    folded = fold(text)
    if _SHOWCASE_BLOCK.search(folded):
        return False
    letters = [c for c in text if c.isalpha()]
    if len(letters) >= 20 and sum(c.isupper() for c in letters) > len(letters) / 2:
        return False
    return drop.get("is_admin_drop") or "anonixx" not in folded


async def _best(db, query: dict, scan: int, keep: int) -> list:
    from app.utils.search_engine import engagement
    docs = await db["drops"].find(query).sort("created_at", -1).limit(scan).to_list(scan)
    docs.sort(key=lambda d: -engagement(d))
    picked, seen = [], set()
    for d in docs:
        key = fold(d.get("confession") or "")[:120] or str(d["_id"])
        if key in seen or not _showcase_ok(d):
            continue
        seen.add(key)
        picked.append(d)
        if len(picked) == keep:
            break
    return [_public_post(p) for p in await batch_format_drops(picked, None, db)]


async def _places_with_pages(db) -> list:
    counts = await asyncio.gather(*(
        db["drops"].count_documents(_place_query(name), limit=PLACE_PAGE_MIN) for name in PLACES.values()
    ))
    return [{"id": pid, "label": name} for (pid, name), n in zip(PLACES.items(), counts) if n >= PLACE_PAGE_MIN]


@router.get("/places")
async def public_places(db = Depends(get_database)):
    """Places with enough safe confessions to make a page."""
    return {"places": await _places_with_pages(db)}


@router.get("/places/{place}")
async def public_place(place: str, db = Depends(get_database)):
    """Safe confessions that mention a place or were posted from it. Never mature, never hookups."""
    name = PLACES.get(place)
    if not name:
        raise HTTPException(status_code=404, detail="Place not found")
    return {"place": place, "label": name, "posts": await _best(db, _place_query(name), 150, 30)}


@router.get("/confessions")
async def public_confessions(db = Depends(get_database)):
    """The confessions hub: the strongest recent safe confessions, plus topics and places that have pages."""
    posts, topics, places = await asyncio.gather(
        _best(db, {"$and": [_SAFE_CONFESSION, _NOT_THIN]}, 200, 12),
        public_topics(db),
        _places_with_pages(db),
    )
    return {"posts": posts, "topics": topics["topics"], "places": places}
