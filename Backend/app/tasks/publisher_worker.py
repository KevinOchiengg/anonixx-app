"""Publishes queued drops to TikTok, Facebook, Instagram and X at the same time.
Telegram gets only the drops the super admin sends there by hand.
Facebook and Instagram get the drop in the Anonixx look (social_file.py): videos, voices and written drops as
Reels, photos as photos. X posts the drop's card, TikTok the real media.
Instagram gets at most one post per INSTAGRAM_POST_GAP_MINUTES; a drop that lands inside the gap is
held as an Instagram-only follow-up for when it ends (only the newest one waits). A super admin's manual post
("manual": True) keeps its caption, goes only to the pages in "only", skips the spacing and isn't retried.
Each platform's result is saved as it happens; retries go only to the platforms that failed. A post that may
already be live is "unconfirmed" and never sent again by the worker.
Queue status: queued | processing | posted | partial | failed | failed_permanent | unconfirmed | skipped.
partial and failed are retried while next_retry_at is set."""

import asyncio
import logging
from datetime import datetime, timezone, timedelta

from bson import ObjectId
from pymongo import ReturnDocument

from app.config import settings
from app.database import get_database
from app.services.tiktok_publisher    import tiktok_publisher
from app.services.facebook_publisher  import facebook_publisher
from app.services.instagram_publisher import instagram_publisher, PlatformSkipped
from app.services.x_publisher         import x_publisher
from app.services.telegram_publisher  import telegram_publisher
from app.services.social_post         import UNCONFIRMED, PublishUnconfirmed
from app.services.social_links        import short_link
from app.utils.content_mode import socials_safe

log = logging.getLogger(__name__)

# ── Tuning ───────────────────────────────────────────────────────
POLL_INTERVAL_SECONDS = 30
BATCH_SIZE            = 5
MAX_RETRIES           = 3
RETRY_DELAYS          = [300, 900, 3600]   # 5 min → 15 min → 1 h
STUCK_AFTER           = timedelta(minutes=30)   # longer than any real post takes

PUBLISHERS = {
    "tiktok": tiktok_publisher, "facebook": facebook_publisher,
    "instagram": instagram_publisher, "x": x_publisher, "telegram": telegram_publisher,
}
BY_HAND = {"telegram"}   # never posted to automatically
SETTLED = {"posted", "skipped", "held", "unconfirmed"}   # never sent again


class InstagramSpaced(PlatformSkipped):
    """Instagram posted inside the gap; the drop can go out at retry_at."""

    def __init__(self, retry_at: datetime):
        super().__init__("Instagram posted recently")
        self.retry_at = retry_at


class ClaimLost(Exception):
    """Another worker took this entry over; stop without posting."""


FOLLOW_UP_FIELDS = ("drop_id", "sender_id", "theme", "media_type", "confession", "media_url", "teaser_image_url", "adult_ok")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _open_platforms(entry: dict, results: dict) -> list[str]:
    """Connected platforms this entry still has to reach."""
    only = entry.get("only") or [p for p in PUBLISHERS if p not in BY_HAND]
    return [
        p for p, publisher in PUBLISHERS.items()
        if p in only and publisher.is_configured() and (results.get(p) or {}).get("status") not in SETTLED
    ]


# ── Worker class ─────────────────────────────────────────────────
class PublisherWorker:

    def __init__(self):
        self._task:    asyncio.Task | None = None
        self._running: bool                = False
        self._ig_claimed_at: datetime | None = None
        self._jobs:    set[asyncio.Task]   = set()

    # ── Lifecycle ─────────────────────────────────────────────────
    async def start(self):
        if self._running:
            return
        self._running = True
        self._task    = asyncio.create_task(self._loop(), name="publisher_worker")
        log.info("PublisherWorker started (poll every %ds)", POLL_INTERVAL_SECONDS)

    async def stop(self):
        self._running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        log.info("PublisherWorker stopped.")

    # ── Main loop ─────────────────────────────────────────────────
    async def _loop(self):
        while self._running:
            try:
                await self.process_batch()
            except Exception:
                log.exception("PublisherWorker: unhandled poll error")
            await asyncio.sleep(POLL_INTERVAL_SECONDS)

    # ── Batch (also exposed to /publisher/trigger) ────────────────
    async def process_batch(self, force: bool = False):
        """Dispatch queued drops. One per SOCIAL_POST_GAP_MINUTES unless forced, so a
        batch upload doesn't flood the official accounts."""
        db  = await get_database()
        now = _now()
        await self._recover_stuck(db, now)
        gap = max(0, settings.SOCIAL_POST_GAP_MINUTES)
        limit = BATCH_SIZE if force or gap == 0 else 1

        if limit == 1:
            recent = await db["publisher_queue"].find_one(
                {"processing_started_at": {"$gte": now - timedelta(minutes=gap)}, "follow_up": {"$exists": False}},
                {"_id": 1},
            )
            if recent:
                return

        entries = await (
            db["publisher_queue"]
            .find({
                "$or": [
                    {"status": "queued", "not_before": None},
                    {"status": "queued", "not_before": {"$lte": now}},
                    {
                        "status":        {"$in": ["failed", "partial"]},
                        "retry_count":   {"$lt": MAX_RETRIES},
                        "next_retry_at": {"$lte": now},
                    },
                ]
            })
            .sort("submitted_at", 1)
            .limit(limit)
            .to_list(length=limit)
        )

        if not entries:
            return

        log.info("PublisherWorker: dispatching %d entries", len(entries))

        for entry in entries:
            job = asyncio.create_task(self._process_entry(entry), name=f"pub_{entry['_id']}")
            self._jobs.add(job)
            job.add_done_callback(self._jobs.discard)

    # ── Single entry ──────────────────────────────────────────────
    async def _process_entry(self, entry: dict):
        db  = await get_database()
        eid = entry["_id"]

        # Atomic claim: only the worker holding it may post or save the result.
        entry = await db["publisher_queue"].find_one_and_update(
            {"_id": eid, "status": entry["status"], "retry_count": entry.get("retry_count", 0)},
            {"$set": {"status": "processing", "processing_started_at": _now(), "claim": ObjectId()}},
            return_document=ReturnDocument.AFTER,
        )
        if not entry:
            return   # another task already claimed this entry

        # Never post link-up drops; 18+ only when an admin switched it on or the super admin posts it by hand.
        try:
            drop = await db["drops"].find_one(
                {"_id": ObjectId(entry.get("drop_id"))},
                {"kind": 1, "sensitivity": 1, "confession": 1, "is_admin_drop": 1},
            )
        except Exception:
            drop = None
        if not drop or drop.get("kind") == "hookup" or not (socials_safe(drop) or entry.get("manual") or entry.get("adult_ok")):
            await db["publisher_queue"].update_one(
                {"_id": eid}, {"$set": {"status": "skipped", "error": "link up / 18+ or deleted: stays on Anonixx", "processed_at": _now()}},
            )
            return

        if drop.get("is_admin_drop") and not drop.get("confession"):
            from app.utils.auto_caption import fill, is_on
            if await is_on(db):
                drop["confession"] = await fill(db, drop)
        if drop.get("confession") and not entry.get("manual"):
            entry["confession"] = drop["confession"]

        results, error = dict(entry.get("platforms") or {}), None
        try:
            new = await self._dispatch_all(db, entry)
            results.update(new)
        except Exception as exc:
            log.exception("PublisherWorker: drop %s couldn't be prepared", entry.get("drop_id"))
            new, error = {}, str(exc) or type(exc).__name__

        if not await self._finish(db, entry, results, error):
            return
        held = new.get("instagram", {}).get("retry_at")
        if held:
            await self._hold_for_instagram(db, entry, held)

    # ── Saving the outcome ────────────────────────────────────────
    async def _finish(self, db, entry: dict, results: dict, error: str | None = None) -> bool:
        """Save the result and plan a retry for platforms that failed. False if the claim was lost."""
        unsure = any(r.get("status") == "unconfirmed" for r in results.values())
        reached = unsure or any(r.get("status") == "posted" for r in results.values())
        retry_count = entry.get("retry_count", 0)
        next_retry = None

        if error or _open_platforms(entry, results):
            retry_count += 1
            if not entry.get("manual") and retry_count < MAX_RETRIES:
                next_retry = _now() + timedelta(seconds=RETRY_DELAYS[min(retry_count - 1, len(RETRY_DELAYS) - 1)])
            status = "partial" if reached else "failed" if next_retry else "failed_permanent"
            error = error or "; ".join(f"{p}: {r['error']}" for p, r in results.items() if r.get("status") == "failed")
        elif unsure:
            status, error = "unconfirmed", UNCONFIRMED
        else:
            status = "posted"

        saved = await db["publisher_queue"].update_one(
            {"_id": entry["_id"], "status": "processing", "claim": entry.get("claim")},
            {"$set": {
                "status":        status,
                "platforms":     results,
                "error":         error,
                "retry_count":   retry_count,
                "next_retry_at": next_retry,
                "processed_at":  _now(),
            }},
        )
        log.info("PublisherWorker: drop %s → %s %s", entry.get("drop_id"), status,
                 {p: r.get("status") for p, r in results.items()})
        return saved.matched_count > 0

    async def _recover_stuck(self, db, now: datetime):
        """Entries whose server stopped mid-post. Platforms not reached yet are retried; one that was being
        sent may be live, so it waits for a person. Entries without a claim have no record of what was sent."""
        stuck = await db["publisher_queue"].find(
            {"status": "processing", "processing_started_at": {"$lt": now - STUCK_AFTER}},
        ).to_list(length=50)
        for entry in stuck:
            results = {
                p: {"status": "unconfirmed", "error": UNCONFIRMED} if r.get("status") == "sending" else r
                for p, r in (entry.get("platforms") or {}).items()
            }
            if not entry.get("claim"):
                results.update({p: {"status": "unconfirmed", "error": UNCONFIRMED} for p in _open_platforms(entry, results)})
            unfinished = "The server restarted while posting." if _open_platforms(entry, results) else None
            await self._finish(db, entry, results, unfinished)

    # ── Fan-out to all platforms ──────────────────────────────────
    async def _dispatch_all(self, db, entry: dict) -> dict:
        """Post to every platform still open, at once. Returns each one's result."""
        targets = _open_platforms(entry, entry.get("platforms") or {})
        if not targets:
            raise RuntimeError("None of this post's platforms are connected.")
        media_type   = (entry.get("media_type") or "text").lower()
        confession   = entry.get("confession") or ""
        media_url    = entry.get("media_url")
        teaser_url   = entry.get("teaser_image_url")
        drop_id      = entry.get("drop_id")
        if set(targets) == {"telegram"}:
            return {"telegram": await self._run(db, entry, "telegram", lambda _, on_send: self._call_telegram(db, entry, on_send))}
        if media_type == "voice" and "tiktok" in targets:
            from app.services.audiogram import ensure_audiogram
            video = await ensure_audiogram(db, drop_id)
            if video:
                media_type, media_url = "video", video
        meta_type, meta_url, meta_card = "text", None, teaser_url
        if {"facebook", "instagram"} & set(targets):
            made = await self._file_for_pages(db, entry)
            if made:
                (meta_type, meta_url), meta_card = made, None

        fb_link = None
        if "facebook" in targets and await facebook_publisher.can_comment():
            fb_link = await short_link(db, drop_id, "facebook", entry["_id"])

        def post(platform: str, on_send):
            if platform == "tiktok":
                return self._call_tiktok(media_type, confession, media_url, on_send)
            if platform == "facebook":
                return self._call_facebook(meta_type, confession, meta_url, meta_card, on_send)
            if platform == "telegram":
                return self._call_telegram(db, entry, on_send)
            if platform == "x":
                return self._call_x(media_type, confession, media_url, teaser_url, on_send)
            if entry.get("manual"):
                return self._call_instagram(meta_type, confession, meta_url, meta_card, on_send)
            return self._call_instagram_spaced(db, meta_type, confession, meta_url, meta_card, on_send)

        async def run(platform: str) -> dict:
            result = await self._run(db, entry, platform, post)
            if platform == "facebook" and fb_link and result["status"] == "posted":
                result = await self._comment_link(db, entry, result, fb_link)
            return result

        done = await asyncio.gather(*(run(p) for p in targets))
        return dict(zip(targets, done))

    async def _file_for_pages(self, db, entry: dict) -> tuple[str, str] | None:
        """(type, url) of the drop's file for our pages; None if it couldn't be made, so the card goes out."""
        from app.services import social_file
        from app.services.share_file import shareable
        drop = await db["drops"].find_one({"_id": ObjectId(entry["drop_id"])})
        if not drop:
            return None
        if drop.get("media_type") in ("video", "image") and not shareable(drop, bool(entry.get("manual") or entry.get("adult_ok"))):
            drop = {**drop, "media_type": None, "media_url": None, "images": None}   # media that isn't cleared: words only
        if not drop.get("media_type") and not (drop.get("confession") or "").strip():
            return None
        photo = social_file.kind_of(drop) == "photo"
        urls = await social_file.ensure(db, drop, "post" if photo else "clean")
        return ("image" if photo else "video", urls[0]) if urls else None

    async def _run(self, db, entry: dict, platform: str, post) -> dict:
        """Post to one platform and save its result at once, so a restart can't lose it."""
        async def on_send():
            if not await self._save_result(db, entry, platform, {"status": "sending"}):
                raise ClaimLost("Another worker took this post over.")

        try:
            result = {**await post(platform, on_send), "status": "posted"}
        except InstagramSpaced as e:
            result = {"status": "held", "reason": str(e), "retry_at": e.retry_at}
        except PlatformSkipped as e:
            result = {"status": "skipped", "reason": str(e)}
        except PublishUnconfirmed as e:
            result = {"status": "unconfirmed", "error": str(e)}
        except Exception as e:
            result = {"status": "failed", "error": str(e) or type(e).__name__}
        if result["status"] in ("failed", "unconfirmed"):
            log.warning("PublisherWorker: %s %s for drop %s: %s", platform, result["status"], entry.get("drop_id"), result["error"])
        await self._save_result(db, entry, platform, result)
        return result

    async def _comment_link(self, db, entry: dict, result: dict, link: str) -> dict:
        """The drop's link as the first comment. The result keeps the link until it's in, so a failure or a
        restart leaves it for the admin to add."""
        waiting = {**result, "link_to_add": link}
        await self._save_result(db, entry, "facebook", waiting)
        if not await facebook_publisher.comment(result["thread_id"], f"https://{link}"):
            return waiting
        await self._save_result(db, entry, "facebook", result)
        return result

    async def _save_result(self, db, entry: dict, platform: str, result: dict) -> bool:
        saved = await db["publisher_queue"].update_one(
            {"_id": entry["_id"], "status": "processing", "claim": entry["claim"]},
            {"$set": {f"platforms.{platform}": result}},
        )
        return saved.matched_count > 0

    # ── Platform-specific dispatchers ────────────────────────────
    async def _call_telegram(self, db, entry: dict, on_send=None):
        from app.services import social_file
        drop = await db["drops"].find_one({"_id": ObjectId(entry["drop_id"])})
        urls = drop and await social_file.ensure(db, drop, "clean")
        if not urls:
            raise RuntimeError("Couldn't make the file. Try again.")
        link = await short_link(db, entry["drop_id"], "telegram", entry["_id"])
        return await telegram_publisher.post(
            urls, social_file.kind_of(drop), entry.get("confession") or "", f"https://{link}", on_send=on_send,
        )

    async def _call_tiktok(
        self, media_type: str, confession: str, media_url: str | None, on_send=None
    ):
        if media_type == "video":
            if not media_url:
                raise ValueError("Video drop missing media_url.")
            return await tiktok_publisher.post_video(
                video_url=media_url, confession=confession, on_send=on_send,
            )
        if media_type == "image":
            if not media_url:
                raise ValueError("Image drop missing media_url.")
            return await tiktok_publisher.post_image(
                image_url=media_url, confession=confession, on_send=on_send,
            )
        # text
        if not confession.strip():
            raise ValueError("Text drop has no confession content.")
        return await tiktok_publisher.post_text(confession=confession, on_send=on_send)

    async def _call_facebook(
        self, media_type: str, confession: str, media_url: str | None, teaser_url: str | None, on_send=None,
    ):
        if teaser_url:
            return await facebook_publisher.post_image(image_url=teaser_url, confession=confession, on_send=on_send)
        if media_type == "video":
            if not media_url:
                raise ValueError("Video drop missing media_url.")
            return await facebook_publisher.post_video(
                video_url=media_url, confession=confession, on_send=on_send,
            )
        if media_type == "image":
            if not media_url:
                raise ValueError("Image drop missing media_url.")
            return await facebook_publisher.post_image(
                image_url=media_url, confession=confession, on_send=on_send,
            )
        # text
        if not confession.strip():
            raise ValueError("Text drop has no confession content.")
        return await facebook_publisher.post_text(confession=confession, on_send=on_send)

    async def _call_instagram(
        self, media_type: str, confession: str, media_url: str | None, teaser_url: str | None, on_send=None
    ):
        if teaser_url:
            # The teaser image also solves Instagram's "no text-only posts"
            # limitation — text drops now have something to post.
            return await instagram_publisher.post_image(
                image_url=teaser_url, confession=confession, on_send=on_send,
            )
        if media_type == "video":
            if not media_url:
                raise ValueError("Video drop missing media_url.")
            return await instagram_publisher.post_video(
                video_url=media_url, confession=confession, on_send=on_send,
            )
        if media_type == "image":
            if not media_url:
                raise ValueError("Image drop missing media_url.")
            return await instagram_publisher.post_image(
                image_url=media_url, confession=confession, on_send=on_send,
            )
        # text — Instagram does not support text-only posts
        return await instagram_publisher.post_text(confession=confession)

    async def _call_instagram_spaced(
        self, db, media_type: str, confession: str, media_url: str | None, card_url: str | None, on_send=None
    ):
        """One Instagram post per INSTAGRAM_POST_GAP_MINUTES; a drop inside the gap is held for its end."""
        gap = timedelta(minutes=max(0, settings.INSTAGRAM_POST_GAP_MINUTES))
        now = _now()
        previous = self._ig_claimed_at
        if previous and now - previous < gap:
            raise InstagramSpaced(previous + gap)
        self._ig_claimed_at = now
        recent = await db["publisher_queue"].find_one(
            {"platforms.instagram.status": {"$in": ["posted", "unconfirmed"]}, "processed_at": {"$gte": now - gap}},
            {"processed_at": 1},
            sort=[("processed_at", -1)],
        )
        if recent:
            self._ig_claimed_at = previous
            last = recent["processed_at"]
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            raise InstagramSpaced(last + gap)
        try:
            return await self._call_instagram(media_type, confession, media_url, card_url, on_send)
        except PublishUnconfirmed:
            raise   # it may be live, so the gap still counts
        except Exception:
            self._ig_claimed_at = previous
            raise

    async def _hold_for_instagram(self, db, entry: dict, retry_at: datetime):
        """Queues an Instagram-only copy for when the gap ends; an older held copy gives way."""
        await db["publisher_queue"].update_many(
            {"follow_up": "instagram", "status": "queued"},
            {"$set": {"status": "skipped", "error": "A newer drop took the Instagram slot", "processed_at": _now()}},
        )
        await db["publisher_queue"].insert_one({
            **{k: entry.get(k) for k in FOLLOW_UP_FIELDS},
            "_id":          ObjectId(),
            "only":         ["instagram"],
            "follow_up":    "instagram",
            "not_before":   retry_at,
            "submitted_at": _now(),
            "status":       "queued",
            "retry_count":  0,
        })

    async def _call_x(
        self, media_type: str, confession: str, media_url: str | None, teaser_url: str | None, on_send=None
    ):
        # The teaser card, else the image itself; a video without a card goes out as text.
        image = teaser_url or (media_url if media_type == "image" else None)
        if not image and not confession.strip():
            raise ValueError("Drop has no text or image for X.")
        return await x_publisher.post(confession=confession, image_url=image, on_send=on_send)


# ── Singleton ────────────────────────────────────────────────────
publisher_worker = PublisherWorker()
