"""Feed mixing: MEDIA_RUN media drops, then one text or poll drop, repeating. Each stream pages
separately in one cursor, so nothing is skipped or repeated. With a known country, text slots
take LOCAL_RUN local confessions per global one; either side fills in when the other runs out.

Order is random: every drop has a fixed `rand` in [0, 1), and each fresh feed load picks a new
seed, so drops come in order of (rand + seed) mod 1. The seed rides in the cursor, so paging
keeps the same shuffle.

Cursor: "s=<seed>;m=<key>|<oid>;t=<key>|<oid>;p=<n>" (+ "l=", "g=", "q=" when local first).
A missing key = not started, "END" = exhausted.
"""
import asyncio
import logging
import random
import re
import time
from datetime import datetime, timedelta
from typing import Optional

from bson import ObjectId
from fastapi import HTTPException

from app.utils.content_mode import showcase_ok
from app.utils.search_safety import fold

logger = logging.getLogger(__name__)

MEDIA_RUN = 9
TEXT_EVERY = MEDIA_RUN + 1
PATTERN = ["m"] * MEDIA_RUN + ["t"]
LOCAL_RUN = 2
TEXT_PATTERN = ["l"] * LOCAL_RUN + ["g"]
STREAMS = ("m", "t", "l", "g")

_MEDIA = {"$or": [
    {"media_url": {"$nin": [None, ""]}},
    {"images.0": {"$exists": True}},
]}
_TEXT = {"$and": [
    {"media_url": {"$in": [None, ""]}},
    {"images.0": {"$exists": False}},
]}
_STREAM_FILTER = {"m": _MEDIA, "t": _TEXT}


def is_media_drop(drop: dict) -> bool:
    return bool(drop.get("media_url")) or bool(drop.get("images"))


def _pos(raw: str):
    key, oid = raw.rsplit("|", 1)
    return float(key), ObjectId(oid)


def _parse(cursor: Optional[str]) -> dict:
    state: dict = {"s": random.random(), "m": None, "t": None, "l": None, "g": None, "p": 0, "q": 0}
    # No seed = a fresh load, or a cursor from before random order: start a new shuffle.
    if not cursor or "s=" not in cursor:
        return state
    try:
        for part in cursor.split(";"):
            key, _, val = part.partition("=")
            if key == "s":
                state["s"] = float(val) % 1
            elif key in STREAMS:
                state[key] = "END" if val == "END" else _pos(val)
            elif key == "p":
                state["p"] = int(val) % len(PATTERN)
            elif key == "q":
                state["q"] = int(val) % len(TEXT_PATTERN)
        return state
    except Exception:
        raise HTTPException(status_code=400, detail="Bad cursor.")


def _encode_pos(pos) -> str:
    return "END" if pos == "END" else f"{pos[0]!r}|{pos[1]}"


def _encode(state: dict) -> str:
    parts = [f"s={state['s']!r}"]
    for k in STREAMS:
        if state.get(k) is not None:
            parts.append(f"{k}={_encode_pos(state[k])}")
    parts.append(f"p={state['p']}")
    if state.get("q"):
        parts.append(f"q={state['q']}")
    return ";".join(parts)


def _stream_filter(kind: str, country: Optional[str]) -> dict:
    if kind == "l":
        return {"$and": [_TEXT, {"feed_country": country}]}
    if kind == "g":
        return {"$and": [_TEXT, {"feed_country": {"$ne": country}}]}   # $ne also matches untagged drops
    return _STREAM_FILTER[kind]


def _stream_pipeline(base: dict, kind: str, pos, seed: float, limit: int, country: Optional[str] = None) -> list:
    """One page of a stream in shuffle order, after `pos`; each row carries its sort key in `_k`."""
    conds = [c for c in (base, _stream_filter(kind, country)) if c]
    pipeline = [
        {"$match": conds[0] if len(conds) == 1 else {"$and": conds}},
        {"$addFields": {"_k": {"$mod": [{"$add": [{"$ifNull": ["$rand", 0.5]}, seed]}, 1]}}},
    ]
    if pos:
        k, oid = pos
        pipeline.append({"$match": {"$or": [{"_k": {"$gt": k}}, {"_k": k, "_id": {"$gt": oid}}]}})
    pipeline += [{"$sort": {"_k": 1, "_id": 1}}, {"$limit": limit + 1}]
    return pipeline


# Drops get their `rand` here rather than at every place that creates one. It runs in the
# background: until then a new drop sorts as rand 0.5 (see _stream_pipeline).
RAND_FILL_EVERY = 30   # seconds
_rand_filled_at = 0.0
_background: set = set()


async def _fill_rand_now(db) -> None:
    try:
        await db["drops"].update_many({"rand": {"$exists": False}}, [{"$set": {"rand": {"$rand": {}}}}])
    except Exception:
        logger.exception("feed rand fill failed")


def _fill_rand(db) -> None:
    global _rand_filled_at
    if time.monotonic() - _rand_filled_at < RAND_FILL_EVERY:
        return
    _rand_filled_at = time.monotonic()
    task = asyncio.create_task(_fill_rand_now(db))
    _background.add(task)
    task.add_done_callback(_background.discard)


async def fetch_mixed(db, base_query: dict, limit: int, cursor: Optional[str], country: Optional[str] = None):
    """Returns (rows, next_cursor, has_more) for one page of the mixed feed, in random order.
    With `country`, text slots favour confessions from that country (local first)."""
    _fill_rand(db)
    state = _parse(cursor)
    kinds = ("m", "l", "g") if country else ("m", "t")
    # The streams don't depend on each other: ask for them all at once (one wait, not several).
    async def stream(kind: str) -> list:
        if state[kind] == "END":
            return []
        pipeline = _stream_pipeline(base_query, kind, state[kind], state["s"], limit, country)
        return await db["drops"].aggregate(pipeline).to_list(None)

    buf: dict = dict(zip(kinds, await asyncio.gather(*(stream(k) for k in kinds))))

    def preference(slot: str, q: int) -> list:
        text = (["l", "g"] if TEXT_PATTERN[q % len(TEXT_PATTERN)] == "l" else ["g", "l"]) if country else ["t"]
        return text + ["m"] if slot == "t" else ["m"] + text

    fetched = {k: len(v) for k, v in buf.items()}
    taken: dict = {k: [] for k in kinds}
    rows: list = []
    p, q = state["p"], state["q"]
    while len(rows) < limit:
        slot = PATTERN[p % len(PATTERN)]
        kind = next((k for k in preference(slot, q) if buf[k]), None)
        if kind is None:
            break
        row = buf[kind].pop(0)
        taken[kind].append(row)
        rows.append(row)
        p += 1
        if kind != "m":
            q += 1

    has_more = any(buf[k] for k in kinds)
    nxt = {**{k: state[k] for k in STREAMS}, "s": state["s"], "p": p % len(PATTERN), "q": q % len(TEXT_PATTERN)}
    for kind in kinds:
        if taken[kind]:
            last = taken[kind][-1]
            nxt[kind] = (last["_k"], last["_id"])
        if not buf[kind] and fetched[kind] <= limit:
            nxt[kind] = "END"
    for row in rows:
        row.pop("_k", None)
    return rows, (_encode(nxt) if has_more else None), has_more


# ── Promoted drops: pinned ones at the top of page one, boosted a few slots down.
MAX_PROMOTED = 4
BOOST_SLOTS = (2, 5)


def not_promoted(now: datetime) -> dict:
    return {"$or": [{"promo_until": None}, {"promo_until": {"$lte": now}}]}


async def fetch_promoted(db, base_query: dict, now: datetime) -> list:
    """Pinned drops first (newest), then a random pick of boosted ones, so every paid
    boost gets its turn when there are more than the slots."""
    def q(extra: dict) -> dict:
        live = {"promo_until": {"$gt": now}, **extra}
        return {"$and": [base_query, live]} if base_query else live
    pins, boosts = await asyncio.gather(
        db["drops"].find(q({"promo_kind": "pin"})).sort([("created_at", -1)]).limit(MAX_PROMOTED).to_list(None),
        db["drops"].aggregate([{"$match": q({"promo_kind": {"$ne": "pin"}})}, {"$sample": {"size": MAX_PROMOTED}}]).to_list(None),
    )
    return pins + boosts[:MAX_PROMOTED - len(pins)]


def splice_promoted(page: list, promoted: list) -> list:
    pinned = [d for d in promoted if d.get("promo_kind") == "pin"]
    boosted = [d for d in promoted if d.get("promo_kind") != "pin"]
    out = pinned + list(page)
    for slot, d in zip(BOOST_SLOTS, boosted):
        out.insert(min(len(pinned) + slot, len(out)), d)
    out.extend(boosted[len(BOOST_SLOTS):])
    return out


# Showcase: a first-time visitor's first page starts with a few of the drops people watch to the
# end most, local ones and ones that do well at this time of day first (utils/ranker.py).
SHOWCASE_COUNT = 5
SHOWCASE_POOL = 10
SHOWCASE_SCAN = 200
SHOWCASE_DAYS = 14
SHOWCASE_MIN_VIEWS = 20
SHOWCASE_LOCAL = 0.15


def _showcase_score(d: dict, day=None, country: Optional[str] = None) -> tuple:
    from app.utils import ranker
    acts = (d.get("likes_count") or 0) + (d.get("thread_count") or 0) + (d.get("saves_count") or 0) + (d.get("unlock_count") or 0)
    views = max(d.get("views_count") or 0, (d.get("ws") or {}).get("n", 0))
    judged = views >= SHOWCASE_MIN_VIEWS
    if not judged:
        return (False, acts, acts)
    local = SHOWCASE_LOCAL if country and d.get("feed_country") == country else 0.0
    return (True, ranker.quality(d) + min(acts / views, 1.0) + ranker.time_lift(d, day) + local, acts)


async def fetch_showcase(db, base_query: dict, now: datetime, day=None, country: Optional[str] = None) -> list:
    since = now - timedelta(days=SHOWCASE_DAYS)
    query = {"$and": [base_query, {"created_at": {"$gte": since}}]}
    # Score on a handful of fields first; only the few picked come back in full.
    fields = {"likes_count": 1, "thread_count": 1, "saves_count": 1, "unlock_count": 1, "views_count": 1,
              "ws": 1, "wsp": 1, "feed_country": 1, "kind": 1, "media_type": 1, "media_url": 1, "images": 1,
              "mood_tag": 1, "category": 1, "sensitivity": 1}
    rows = await db["drops"].find(query, fields).sort([("likes_count", -1), ("created_at", -1)]) \
        .limit(SHOWCASE_SCAN).batch_size(SHOWCASE_SCAN).to_list(None)   # one batch: no second trip
    # Something has to have happened on a drop for it to count as one of the best.
    rows = [d for d in rows if _showcase_score(d)[2] > 0 or (d.get("ws") or {}).get("done")]
    if not rows:
        return []
    pool = sorted(rows, key=lambda d: _showcase_score(d, day, country), reverse=True)[:SHOWCASE_POOL]
    picks = [d["_id"] for d in random.sample(pool, min(SHOWCASE_COUNT, len(pool)))]
    full = {d["_id"]: d async for d in db["drops"].find({"_id": {"$in": picks}})}
    return [full[i] for i in picks if i in full]


def splice_showcase(page: list, showcase: list) -> list:
    """Lead with the showcase drops, then the page without repeats of them."""
    ids = {d["_id"] for d in showcase}
    return list(showcase) + [d for d in page if d["_id"] not in ids]


# A new guest's very first drop: one well-liked text confession, so they see what Anonixx is
# before any video. Picked at random from the top few so it rotates.
OPENER_DAYS = 30
OPENER_POOL = 5
OPENER_SCAN = 40
_PROMPT = re.compile(r"\bconfess\b")  # "Confess the ..." prompts ask; they don't confess
OPENER_MIN_CHARS = 60


async def fetch_opener(db, base_query: dict, now: datetime) -> Optional[dict]:
    text_only = {
        "created_at": {"$gte": now - timedelta(days=OPENER_DAYS)},
        "kind": {"$ne": "hookup"},
        "media_url": {"$in": [None, ""]},
        "images": {"$in": [None, []]},
        "poll": {"$in": [None, {}]},
        "$expr": {"$gte": [{"$strLenCP": {"$trim": {"input": {"$ifNull": ["$confession", ""]}}}}, OPENER_MIN_CHARS]},
    }
    scan = await db["drops"].find({"$and": [base_query, text_only]}) \
        .sort([("likes_count", -1), ("created_at", -1)]).limit(OPENER_SCAN).to_list(None)
    pool = [d for d in scan if _opener_ok(d)][:OPENER_POOL]
    return random.choice(pool) if pool else None


def _opener_ok(drop: dict) -> bool:
    """A real confession: not an official "Confess ..." prompt and not a post about Anonixx."""
    folded = fold(drop.get("confession") or "")
    return showcase_ok(drop) and not _PROMPT.search(folded) and "anonixx" not in folded


def lead_with(page: list, drop: Optional[dict]) -> list:
    if not drop:
        return page
    return [drop] + [d for d in page if d["_id"] != drop["_id"]]


async def _nothing():
    return None


async def first_page_extras(db, *, stream_query: dict, pool_query: dict, now: datetime, day=None,
                            country: Optional[str] = None, showcase: bool = False, opener: bool = False,
                            opener_query: Optional[dict] = None):
    """(showcase, promoted, opener) for page one, read at the same time. Each is independent of
    the page itself, so callers can run this alongside the page fetch."""
    picks, promoted, first = await asyncio.gather(
        fetch_showcase(db, stream_query, now, day, country) if showcase else _nothing(),
        fetch_promoted(db, pool_query, now),
        fetch_opener(db, stream_query if opener_query is None else opener_query, now) if opener else _nothing(),
    )
    return picks or [], promoted, first


def apply_first_page_extras(page: list, extras) -> list:
    showcase, promoted, opener = extras
    if showcase:
        page = splice_showcase(page, showcase)
    return lead_with(splice_promoted(page, promoted), opener)


def keep_rhythm(page: list, start: int) -> list:
    """Text and poll drops only at every TEXT_EVERY-th place in the session (counted from
    `start`). Extra ones wait for a later load, unless media is running out."""
    media = [d for d in page if is_media_drop(d)]
    text = [d for d in page if not is_media_drop(d)]
    media_scarce = len(media) <= len(page) // 2
    out: list = []
    n = start
    while media or (text and media_scarce):
        if text and (n % TEXT_EVERY == TEXT_EVERY - 1 or not media):
            out.append(text.pop(0))
        else:
            out.append(media.pop(0))
        n += 1
    if text and (not out or n % TEXT_EVERY == TEXT_EVERY - 1):
        out.append(text.pop(0))
    return out


def reslot(page: list, shuffled: list) -> list:
    """Keep the media/text rhythm of `page` while using the order of `shuffled`
    (affinity ordering) inside each kind."""
    pools = {True: [d for d in shuffled if is_media_drop(d)],
             False: [d for d in shuffled if not is_media_drop(d)]}
    return [pools[is_media_drop(d)].pop(0) for d in page]
