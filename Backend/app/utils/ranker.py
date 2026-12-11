"""Feed ranker: picks the best drops for a viewer from a wider set of candidates.

A drop's score blends five things:
  - taste: how well it matches what this viewer engages with (utils/taste.py)
  - quality: how much of it viewers actually watch, from every view (watch_stats below)
  - newcomer: a fair test for new drops, so each gets seen before it is judged
  - freshness: a light lift for recent drops
  - time of day: how much better the drop, and drops like it, do at this part of the viewer's
    day than at any hour (learned from watches, never shown)
plus a little noise so the feed never sets into the same order.

Rolled out by FEED_RANKER: "off", "ab" (half of viewers, split by viewer key) or "on".
Each viewer's daily watch time is kept in feed_ab, so the two halves can be compared.
"""
import hashlib
import math
import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

from app.config import settings
from app.utils import taste
from app.utils.ad_targeting import COUNTRY_TZ, local_hour
from app.utils.feed_mix import is_media_drop

OVERFETCH = 3          # candidates read per slot served
TEST_VIEWS = 30        # views a new drop gets before it stands on its quality alone
TEST_HOURS = 72
FRESH_HOURS = 72
PRIOR_VIEWS = 10       # quality starts at the average and moves as views come in
PRIOR_GOOD = 0.35
PRIOR_SKIP = 0.4
AB_DAYS_KEPT = 90
MAX_WATCH_MS = 120_000

W_TASTE = 1.0
W_QUALITY = 1.5
W_NEWCOMER = 0.8
W_FRESH = 0.4
W_TIME = 2.0
NOISE = 0.35

# Parts of the viewer's day, by local hour.
PARTS = (("late", 22, 5), ("morning", 5, 12), ("afternoon", 12, 17), ("evening", 17, 22))
PART_PRIOR = 30         # views before a drop's own time-of-day record counts fully
FEATURE_PRIOR = 200     # same, for a feature across all drops
DAYPART_CACHE_S = 600

_STAT_KEYS = {"watch_done": "done", "watch_long": "long", "skip": "skip"}


def bucket(viewer_key: Optional[str]) -> int:
    if not viewer_key:
        return 0
    return int(hashlib.sha1(viewer_key.encode()).hexdigest()[:8], 16) % 2


def enabled(viewer_key: Optional[str]) -> bool:
    mode = (settings.FEED_RANKER or "off").lower()
    return mode == "on" or (mode == "ab" and bucket(viewer_key) == 1)


def _age_hours(drop: dict, now: datetime) -> Optional[float]:
    created = drop.get("created_at")
    if not created:
        return None
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    return max(0.0, (now - created).total_seconds() / 3600)


def quality(drop: dict) -> float:
    ws = drop.get("ws") or {}
    n = ws.get("n", 0) + PRIOR_VIEWS
    good = ws.get("done", 0) + 0.5 * ws.get("long", 0) + PRIOR_VIEWS * PRIOR_GOOD
    skip = ws.get("skip", 0) + PRIOR_VIEWS * PRIOR_SKIP
    return good / n - 0.5 * skip / n


def newcomer(drop: dict, now: datetime) -> float:
    age = _age_hours(drop, now)
    views = (drop.get("ws") or {}).get("n", 0)
    if age is None or age > TEST_HOURS or views >= TEST_VIEWS:
        return 0.0
    return 1.0 - views / TEST_VIEWS


def part_of_day(tz: Optional[str], country: Optional[str] = None) -> Optional[str]:
    """The viewer's part of day from their device time zone, else their country's."""
    hour = local_hour(tz)
    if hour is None:
        hour = local_hour(COUNTRY_TZ.get(country or ""))
    if hour is None:
        return None
    for name, start, end in PARTS:
        if (start <= hour < end) if start < end else (hour >= start or hour < end):
            return name
    return None


def _time_features(drop: dict) -> list:
    out = [k for k in taste.features(drop) if not k.startswith(("creator:", "topic:"))]
    if drop.get("sensitivity") == "mature":
        out.append("sens:mature")
    return [k.replace(".", "_").replace("$", "_") for k in out]


def _good(action: Optional[str]) -> float:
    return {"watch_done": 1.0, "watch_long": 0.5, "skip": -0.5}.get(action or "", 0.0)


@dataclass
class DayContext:
    part: Optional[str] = None
    # feature -> {"n", "g"} for this part and for every hour
    here: dict = field(default_factory=dict)
    every: dict = field(default_factory=dict)


_day_cache: dict = {"at": 0.0, "docs": {}}


async def day_context(db, tz: Optional[str], country: Optional[str] = None) -> DayContext:
    part = part_of_day(tz, country)
    if not part:
        return DayContext()
    if time.monotonic() - _day_cache["at"] > DAYPART_CACHE_S:
        try:
            docs = {d["_id"]: d.get("f") or {} async for d in db["daypart_stats"].find({})}
            _day_cache.update(at=time.monotonic(), docs=docs)
        except Exception:
            pass
    docs = _day_cache["docs"]
    return DayContext(part, docs.get(part, {}), docs.get("all", {}))


def _rate(stat: Optional[dict], base: float, prior: int) -> float:
    stat = stat or {}
    return (stat.get("g", 0.0) + base * prior) / (stat.get("n", 0) + prior)


def time_lift(drop: dict, ctx: Optional[DayContext]) -> float:
    """How much better this drop, and drops like it, do at this part of day than at any hour."""
    if not ctx or not ctx.part:
        return 0.0
    ws = drop.get("ws") or {}
    overall = (ws.get("done", 0) + 0.5 * ws.get("long", 0) - 0.5 * ws.get("skip", 0)) / ws["n"] if ws.get("n") else 0.0
    here = (drop.get("wsp") or {}).get(ctx.part) or {}
    own = _rate(here, overall, PART_PRIOR) - overall
    feats = _time_features(drop)
    lifts = []
    for k in feats:
        every = _rate(ctx.every.get(k), 0.0, FEATURE_PRIOR)
        lifts.append(_rate(ctx.here.get(k), every, FEATURE_PRIOR) - every)
    shared = sum(lifts) / len(lifts) if lifts else 0.0
    return own + shared


async def record_daypart(db, drop: dict, action: Optional[str], part: Optional[str]) -> None:
    """Counts one view towards the drop's and its features' record at this part of day."""
    if not part or not drop:
        return
    g = _good(action)
    await db["drops"].update_one({"_id": drop["_id"]}, {"$inc": {f"wsp.{part}.n": 1, f"wsp.{part}.g": g}})
    inc = {}
    for k in _time_features(drop):
        inc[f"f.{k}.n"] = 1
        inc[f"f.{k}.g"] = g
    if inc:
        await db["daypart_stats"].update_one({"_id": part}, {"$inc": inc}, upsert=True)
        await db["daypart_stats"].update_one({"_id": "all"}, {"$inc": inc}, upsert=True)


def score(drop: dict, viewer_taste: dict, now: datetime, ctx: Optional[DayContext] = None) -> float:
    match = taste.score(drop, viewer_taste) if viewer_taste else 0.0
    if drop.get("category") == "vulnerable":
        match = min(match, 0.0)   # never pulled deeper into distressing drops
    age = _age_hours(drop, now)
    fresh = max(0.0, 1.0 - age / FRESH_HOURS) if age is not None else 0.0
    return (
        W_TASTE * math.tanh(match / 10)
        + W_QUALITY * quality(drop)
        + W_NEWCOMER * newcomer(drop, now)
        + W_FRESH * fresh
        + W_TIME * time_lift(drop, ctx)
        + random.uniform(0, NOISE)
    )


def top(rows: list, n: int, viewer_taste: dict, ctx: Optional[DayContext] = None) -> list:
    """The best `n` of `rows`, keeping the media/text rhythm of the first `n`."""
    if not rows:
        return []
    now = datetime.now(timezone.utc)
    ranked = sorted(rows, key=lambda d: -score(d, viewer_taste, now, ctx))
    pools = {True: [d for d in ranked if is_media_drop(d)], False: [d for d in ranked if not is_media_drop(d)]}
    out = []
    for d in rows[:n]:
        want = is_media_drop(d)
        src = pools[want] or pools[not want]
        out.append(src.pop(0))
    return out


async def record_watch(db, drop_id, viewer_key: Optional[str], ms: int, action: Optional[str], duration: Optional[float] = None) -> None:
    """Counts one view towards the drop's quality, and the viewer's watch time towards the A/B log.
    The first view that knows a video's length saves it (search filters by length)."""
    inc = {"ws.n": 1}
    if action in _STAT_KEYS:
        inc[f"ws.{_STAT_KEYS[action]}"] = 1
    query = {"_id": drop_id}
    if viewer_key:
        query["sender_id"] = {"$ne": viewer_key}   # your own views don't count
    await db["drops"].update_one(query, {"$inc": inc})
    if duration and 0 < duration < 36000:
        await db["drops"].update_one({"_id": drop_id, "media_type": "video", "duration_seconds": None},
                                     {"$set": {"duration_seconds": round(float(duration), 1)}})
    if not viewer_key:
        return
    now = datetime.now(timezone.utc)
    await db["feed_ab"].update_one(
        {"day": now.strftime("%Y-%m-%d"), "v": viewer_key},
        {"$inc": {"n": 1, "ms": min(max(ms, 0), MAX_WATCH_MS)},
         "$set": {"b": int(enabled(viewer_key)), "at": now}},
        upsert=True,
    )


async def ensure_indexes(db) -> None:
    await db["feed_ab"].create_index([("day", 1), ("v", 1)], unique=True, background=True)
    await db["feed_ab"].create_index("at", expireAfterSeconds=AB_DAYS_KEPT * 86400, background=True)
