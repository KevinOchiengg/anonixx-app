"""Views, watch time and likes of our Facebook and Instagram posts, read from Meta and kept in `social_stats`
(one document per post per platform). Shown in Visitors → Our posts.

Meta only gives a running total, so each post's total at 7 days old is kept apart as `week`: old and new posts
are compared on the same length of time."""

import asyncio
import logging
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import httpx
from bson import ObjectId

from app.services import meta_token
from app.services.facebook_publisher import facebook_publisher
from app.services.instagram_publisher import instagram_publisher

log = logging.getLogger(__name__)

STATS = "social_stats"
STATE_ID = "social_stats"   # in admin_state
READERS = {"facebook": facebook_publisher, "instagram": instagram_publisher}

LINKS_OUT_AT = datetime(2026, 12, 28, 22, 15, tzinfo=timezone.utc)   # captions carry no link from here on
WEEK = timedelta(days=7)
WEEK_GRACE = timedelta(days=1)      # a 7-day total read later than this isn't one
READ_EVERY = timedelta(hours=12)
READ_EVERY_OLD = timedelta(days=3)
READ_UNTIL = timedelta(days=30)
RETRY_AFTER = timedelta(hours=1)
POSTS_PER_PASS = 30
LIST_LIMIT = 300
STOP_CODES = {4, 17, 32, 190, 613}   # Meta is limiting us, or our key ended: asking for the next post won't help

FB_VIEWS = ("fb_reels_total_plays", "blue_reels_play_count", "post_video_views", "total_video_views")
FB_WATCH = ("post_video_avg_time_watched", "total_video_avg_time_watched")
FB_LIKES = ("post_video_likes_by_reaction_type", "total_video_reactions_by_type_total")
PAGE_POST = re.compile(r"\b\d+_\d+\b")


class MetaRefused(Exception):
    def __init__(self, error: dict):
        super().__init__(error.get("message") or "Unknown error")
        self.code = error.get("code")


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Reading one post ─────────────────────────────────────────────

async def _get(client: httpx.AsyncClient, path: str, **params) -> dict:
    res = await client.get(f"{meta_token.GRAPH_API_BASE}/{path}", params={**params, "access_token": meta_token.current()})
    data = res.json()
    if "error" in data:
        raise MetaRefused(data["error"])
    return data


def _values(data: dict) -> dict:
    """{metric: value} from an insights answer. Metrics Meta has no numbers for yet are left out."""
    out = {}
    for row in data.get("data") or []:
        value = (row.get("total_value") or {}).get("value")
        if value is None and row.get("values"):
            value = row["values"][-1].get("value")
        if value is not None:
            out[row["name"]] = value
    return out


def _first(values: dict, names: tuple[str, ...]):
    return next((values[n] for n in names if n in values), None)


def _known(**numbers) -> dict:
    return {k: v for k, v in numbers.items() if v is not None}


async def _read_facebook(client: httpx.AsyncClient, result: dict) -> dict:
    page_post = PAGE_POST.search(f"{result.get('thread_id') or ''} {result.get('url') or ''}")
    if page_post:   # a photo or words
        post = page_post.group()
        values = _values(await _get(client, f"{post}/insights", metric="post_media_view"))
        likes = await _get(client, post, fields="reactions.summary(total_count).limit(0)")
        return _known(
            views=values.get("post_media_view"),
            likes=((likes.get("reactions") or {}).get("summary") or {}).get("total_count"),
        )
    values = _values(await _get(client, f"{result['post_id']}/video_insights"))
    likes = _first(values, FB_LIKES)
    return _known(
        views=_first(values, FB_VIEWS), watch_ms=_first(values, FB_WATCH),
        likes=sum(likes.values()) if isinstance(likes, dict) else likes,
    )


async def _read_instagram(client: httpx.AsyncClient, result: dict) -> dict:
    metrics = "views,likes" if "/p/" in (result.get("url") or "") else "views,likes,ig_reels_avg_watch_time"
    values = _values(await _get(client, f"{result['post_id']}/insights", metric=metrics))
    return _known(views=values.get("views"), likes=values.get("likes"), watch_ms=values.get("ig_reels_avg_watch_time"))


READ = {"facebook": _read_facebook, "instagram": _read_instagram}


# ── Collecting (called by the admin monitor every 15 minutes) ────

def _wants_week(posted_at: datetime, stat: dict, now: datetime) -> bool:
    return "week" not in stat and WEEK <= now - posted_at < WEEK + WEEK_GRACE


def _is_due(posted_at: datetime, stat: dict, now: datetime) -> bool:
    read_at = stat.get("read_at")
    if not read_at:
        return True
    if _wants_week(posted_at, stat, now):
        return read_at < posted_at + WEEK or now - read_at >= RETRY_AFTER
    return now - read_at >= (READ_EVERY if now - posted_at < WEEK else READ_EVERY_OLD)


async def _posts(db, since: datetime) -> list[dict]:
    """Every post of ours that is live on Facebook or Instagram, newest first, with what we know about it."""
    entries = await db["publisher_queue"].find(
        {"processed_at": {"$gte": since}, "$or": [{f"platforms.{p}.status": "posted"} for p in READERS]},
        {"platforms": 1, "processed_at": 1, "drop_id": 1, "confession": 1},
    ).sort("processed_at", -1).to_list(None)
    posts = [
        {"_id": f"{e['_id']}:{p}", "entry": e, "platform": p, "result": r}
        for e in entries for p in READERS
        if (r := (e.get("platforms") or {}).get(p) or {}).get("status") == "posted" and r.get("post_id")
    ]
    stats = {s["_id"]: s for s in await db[STATS].find({"_id": {"$in": [p["_id"] for p in posts]}}).to_list(None)}
    for post in posts:
        post["stat"] = stats.get(post["_id"], {})
        post["posted_at"] = post["stat"].get("posted_at") or post["entry"]["processed_at"]
    return posts


async def collect(db) -> int:
    """Read the posts whose numbers are due. Returns how many were read."""
    now = _now()
    due = [
        p for p in await _posts(db, now - READ_UNTIL)
        if READERS[p["platform"]].is_configured() and _is_due(p["posted_at"], p["stat"], now)
    ]
    if not due:
        return 0
    due.sort(key=lambda p: not _wants_week(p["posted_at"], p["stat"], now))   # these can't wait

    read, problem = 0, None
    try:
        await meta_token.prepare()
        async with httpx.AsyncClient(timeout=30.0) as client:
            for post in due[:POSTS_PER_PASS]:
                error = await _read_one(db, client, post, now)
                if error and error.code in STOP_CODES:
                    problem = str(error)
                    break
                read += not error
    except (httpx.HTTPError, ValueError, KeyError) as e:
        problem = f"Meta didn't answer ({type(e).__name__})"
    except RuntimeError as e:   # prepare(): Meta refused our key
        problem = str(e)
    if problem:
        log.warning("Our posts: stopped early: %s", problem)
    await db["admin_state"].update_one({"_id": STATE_ID}, {"$set": {"problem": problem, "ran_at": now}}, upsert=True)
    return read


async def _read_one(db, client: httpx.AsyncClient, post: dict, now: datetime) -> MetaRefused | None:
    platform, entry = post["platform"], post["entry"]
    save = {"platform": platform, "drop_id": entry.get("drop_id"), "entry_id": entry["_id"],
            "posted_at": post["posted_at"], "read_at": now}
    try:
        numbers = await READ[platform](client, post["result"])
    except MetaRefused as e:
        if e.code in STOP_CODES:
            return e
        log.warning("Our posts: %s post %s: %s", platform, post["result"]["post_id"], e)
        await db[STATS].update_one({"_id": post["_id"]}, {"$set": {**save, "error": str(e)}}, upsert=True)
        return e
    save.update(numbers)
    if "views" in numbers and _wants_week(post["posted_at"], post["stat"], now):
        save["week"] = numbers
    await db[STATS].update_one({"_id": post["_id"]}, {"$set": save, "$unset": {"error": ""}}, upsert=True)
    return None


# ── The report ───────────────────────────────────────────────────

def _average(numbers: list) -> float | None:
    return round(sum(numbers) / len(numbers), 1) if numbers else None


async def _visits(db, entry_ids: list[ObjectId], since: datetime) -> dict:
    """{entry_id: [when each visit from that Facebook post's own link began]}. Posts without a link are left out."""
    links = {
        link["_id"]: link["entry_id"]
        for link in await db["social_links"].find({"entry_id": {"$in": entry_ids}, "platform": "facebook"}).to_list(None)
    }
    began: dict = {entry_id: {} for entry_id in links.values()}
    if links:
        for v in await db["site_events"].find(
            {"type": "view", "created_at": {"$gte": since}, "utm.campaign": {"$in": list(links)}},
            {"sid": 1, "created_at": 1, "utm.campaign": 1},
        ).to_list(None):
            visits = began[links[v["utm"]["campaign"]]]
            visits[v["sid"]] = min(v["created_at"], visits.get(v["sid"], v["created_at"]))
    return {entry_id: list(v.values()) for entry_id, v in began.items()}


async def _comparison(db, now: datetime) -> dict:
    """Posts with a link in the caption beside posts without, each counted for its first 7 days."""
    stats = await db[STATS].find({"week": {"$exists": True}}).to_list(None)
    visits = await _visits(
        db, [s["entry_id"] for s in stats if s["platform"] == "facebook"], min((s["posted_at"] for s in stats), default=now),
    )
    groups: dict = defaultdict(lambda: {"views": [], "visits": []})
    for s in stats:
        group = groups["link" if s["posted_at"] < LINKS_OUT_AT else "no_link"]
        group["views"].append(s["week"]["views"])
        if s["platform"] == "facebook" and s["entry_id"] in visits:
            group["visits"].append(sum(at < s["posted_at"] + WEEK for at in visits[s["entry_id"]]))
    waiting = [p for p in await _posts(db, max(LINKS_OUT_AT, now - WEEK)) if p["posted_at"] >= LINKS_OUT_AT and "week" not in p["stat"]]
    return {
        **{name: {"posts": len(groups[name]["views"]), "views": _average(groups[name]["views"]), "visits": _average(groups[name]["visits"])}
           for name in ("link", "no_link")},
        "waiting": len(waiting),
        "next_at": min((p["posted_at"] + WEEK for p in waiting), default=None),
    }


async def report(db, since: datetime) -> dict:
    now = _now()
    posts = (await _posts(db, since))[:LIST_LIMIT]
    drop_ids = {ObjectId(p["entry"]["drop_id"]) for p in posts if ObjectId.is_valid(p["entry"].get("drop_id") or "")}
    visits, comparison, bio, drops, state = await asyncio.gather(
        _visits(db, [p["entry"]["_id"] for p in posts], since),
        _comparison(db, now),
        db["site_events"].distinct("sid", {
            "type": "view", "created_at": {"$gte": since}, "utm.source": "instagram", "utm.medium": "bio",
        }),
        db["drops"].find(
            {"_id": {"$in": list(drop_ids)}}, {"cover_url": 1, "image_url": 1, "images": 1, "card_image_url": 1},
        ).to_list(None),
        db["admin_state"].find_one({"_id": STATE_ID}),
    )
    pictures = {
        str(d["_id"]): d.get("cover_url") or d.get("image_url") or (d.get("images") or [None])[0] or d.get("card_image_url")
        for d in drops
    }

    rows = []
    for p in posts:
        entry, stat = p["entry"], p["stat"]
        rows.append({
            "id": p["_id"], "platform": p["platform"], "drop_id": entry.get("drop_id"), "url": p["result"].get("url"),
            "caption": (entry.get("confession") or "").strip()[:160], "picture": pictures.get(entry.get("drop_id")),
            "posted_at": p["posted_at"], "views": stat.get("views"), "likes": stat.get("likes"),
            "watched": round(stat["watch_ms"] / 1000, 1) if stat.get("watch_ms") is not None else None,
            "visits": len(visits[entry["_id"]]) if p["platform"] == "facebook" and entry["_id"] in visits else None,
            "error": stat.get("error"),
        })

    counted = [r for r in rows if r["views"] is not None]
    views = sum(r["views"] for r in counted)
    watched = [(r["watched"], r["views"]) for r in counted if r["watched"] is not None and r["views"]]
    from_posts = sum(r["visits"] or 0 for r in rows)
    return {
        "posts": rows,
        "totals": {
            "posts": len(rows), "counted": len(counted), "views": views if counted else None,
            "watched": round(sum(w * v for w, v in watched) / sum(v for _, v in watched), 1) if watched else None,
            "visits": from_posts + len(bio), "bio_visits": len(bio),
        },
        "comparison": comparison,
        "problem": (state or {}).get("problem"),
        "read_at": (state or {}).get("ran_at"),
    }
