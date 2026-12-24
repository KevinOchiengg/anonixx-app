"""Publishes queued drops to TikTok, Facebook, Instagram and X at the same time.
Videos go to Facebook and Instagram as Reels (the watermarked share file), voice drops as
their audiogram; text drops post the teaser card. X posts the card, TikTok the real media.
Instagram gets at most one post per INSTAGRAM_POST_GAP_MINUTES; a drop that lands inside the gap is
held as an Instagram-only follow-up for when it ends (only the newest one waits). A super admin's manual post
("manual": True) keeps its caption, goes only to the pages in "only", skips the spacing and isn't retried.
Queue status: posted | partial | failed (retried) | failed_permanent."""

import asyncio
import logging
from contextlib import nullcontext
from datetime import datetime, timezone, timedelta

from bson import ObjectId

from app.config import settings
from app.database import get_database
from app.services.tiktok_publisher    import tiktok_publisher
from app.services.facebook_publisher  import facebook_publisher
from app.services.instagram_publisher import instagram_publisher, PlatformSkipped
from app.services.x_publisher         import x_publisher
from app.utils.content_mode import socials_safe
from app.services.caption_engine import plain_captions

log = logging.getLogger(__name__)

# ── Tuning ───────────────────────────────────────────────────────
POLL_INTERVAL_SECONDS = 30
BATCH_SIZE            = 5
MAX_RETRIES           = 3
RETRY_DELAYS          = [300, 900, 3600]   # 5 min → 15 min → 1 h


class InstagramSpaced(PlatformSkipped):
    """Instagram posted inside the gap; the drop can go out at retry_at."""

    def __init__(self, retry_at: datetime):
        super().__init__("Instagram posted recently")
        self.retry_at = retry_at


FOLLOW_UP_FIELDS = ("drop_id", "sender_id", "theme", "media_type", "confession", "media_url", "teaser_image_url", "adult_ok")


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Worker class ─────────────────────────────────────────────────
class PublisherWorker:

    def __init__(self):
        self._task:    asyncio.Task | None = None
        self._running: bool                = False
        self._ig_claimed_at: datetime | None = None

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
                        "status":        "failed",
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
            asyncio.create_task(
                self._process_entry(entry),
                name=f"pub_{entry['_id']}",
            )

    # ── Single entry ──────────────────────────────────────────────
    async def _process_entry(self, entry: dict):
        db  = await get_database()
        eid = entry["_id"]

        # Atomic lock — prevents double-processing across concurrent tasks.
        locked = await db["publisher_queue"].update_one(
            {"_id": eid, "status": {"$in": ["queued", "failed"]}},
            {"$set": {"status": "processing", "processing_started_at": _now()}},
        )
        if locked.modified_count == 0:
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

        try:
            platform_results, platform_errors = await self._dispatch_all(entry)

            # Determine overall status.
            if platform_results and not platform_errors:
                overall = "posted"
            elif platform_results and platform_errors:
                overall = "partial"   # some succeeded — content is live, don't retry
            else:
                # Every platform errored — raise so the retry logic below fires.
                raise RuntimeError(
                    "; ".join(f"{p}: {e}" for p, e in platform_errors.items())
                )

            await db["publisher_queue"].update_one(
                {"_id": eid},
                {"$set": {
                    "status":       overall,
                    "platforms":    {**platform_results, **{
                        p: {"status": "failed", "error": e}
                        for p, e in platform_errors.items()
                    }},
                    "processed_at": _now(),
                    "error":        None,
                }},
            )
            held = platform_results.get("instagram", {}).get("retry_at")
            if held:
                await self._hold_for_instagram(db, entry, held)
            log.info(
                "PublisherWorker: drop %s → %s  (platforms: %s)",
                entry.get("drop_id"),
                overall,
                list(platform_results.keys()),
            )

        except Exception as exc:
            retry_count  = entry.get("retry_count", 0) + 1
            exhausted    = entry.get("manual") or retry_count >= MAX_RETRIES
            delay        = RETRY_DELAYS[min(retry_count - 1, len(RETRY_DELAYS) - 1)]
            next_retry   = None if exhausted else _now() + timedelta(seconds=delay)
            final_status = "failed_permanent" if exhausted else "failed"

            await db["publisher_queue"].update_one(
                {"_id": eid},
                {"$set": {
                    "status":        final_status,
                    "error":         str(exc),
                    "retry_count":   retry_count,
                    "next_retry_at": next_retry,
                    "processed_at":  _now(),
                }},
            )
            log.warning(
                "PublisherWorker: drop %s failed (attempt %d/%d): %s",
                entry.get("drop_id"), retry_count, MAX_RETRIES, exc,
            )

    # ── Fan-out to all platforms ──────────────────────────────────
    async def _dispatch_all(
        self,
        entry: dict,
    ) -> tuple[dict, dict]:
        """Post to every configured platform at once. Returns (results, errors) per platform."""
        media_type   = (entry.get("media_type") or "text").lower()
        confession   = entry.get("confession") or ""
        media_url    = entry.get("media_url")
        teaser_url   = entry.get("teaser_image_url")
        drop_id      = entry.get("drop_id")
        db           = await get_database()
        # A voice drop goes out as its share video (wall, moving wave, caption) so video apps take it.
        if media_type == "voice" and drop_id:
            from app.services.audiogram import ensure_audiogram
            video = await ensure_audiogram(db, drop_id)
            if video:
                media_type, media_url = "video", video
        # Facebook and Instagram get the watermarked share file for photos and videos, the
        # audiogram for voice, and the teaser card otherwise (text, or media that isn't cleared).
        meta_type, meta_url, meta_card = media_type, media_url, None
        if (entry.get("media_type") or "").lower() in ("video", "image") and drop_id:
            from app.services.share_file import ensure_share_files
            made = await ensure_share_files(db, drop_id, mature_ok=bool(entry.get("manual") or entry.get("adult_ok")))
            if made:
                meta_url = made[1][0]
            else:
                meta_type, meta_card = "text", teaser_url
        elif media_type != "video":
            meta_card = teaser_url

        # Build coroutines for each configured platform (only the chosen ones for a manual post).
        coros: dict[str, object] = {}
        only = set(entry.get("only") or ["tiktok", "facebook", "instagram", "x"])

        if "tiktok" in only and tiktok_publisher.is_configured():
            coros["tiktok"] = self._call_tiktok(media_type, confession, media_url)

        if "facebook" in only and facebook_publisher.is_configured():
            coros["facebook"] = self._call_facebook(
                meta_type, confession, meta_url, meta_card, drop_id=drop_id,
            )

        if "instagram" in only and instagram_publisher.is_configured():
            coros["instagram"] = (
                self._call_instagram(meta_type, confession, meta_url, meta_card) if entry.get("manual")
                else self._call_instagram_spaced(db, meta_type, confession, meta_url, meta_card)
            )

        if "x" in only and x_publisher.is_configured():
            coros["x"] = self._call_x(media_type, confession, media_url, teaser_url, entry.get("drop_id"))

        if not coros:
            raise RuntimeError(
                "No social platforms are configured. "
                "Set at least one of TIKTOK_ACCESS_TOKEN / FACEBOOK_PAGE_ACCESS_TOKEN / "
                "X_API_KEY in your .env file."
            )

        # Run all platforms concurrently; a manual post's caption goes out as written.
        with plain_captions() if entry.get("manual") else nullcontext():
            results = await asyncio.gather(*coros.values(), return_exceptions=True)

        platform_results: dict = {}
        platform_errors:  dict = {}

        for platform, result in zip(coros.keys(), results):
            if isinstance(result, InstagramSpaced):
                platform_results[platform] = {"status": "held", "reason": str(result), "retry_at": result.retry_at}
            elif isinstance(result, PlatformSkipped):
                platform_results[platform] = {
                    "status": "skipped",
                    "reason": str(result),
                }
            elif isinstance(result, Exception):
                platform_errors[platform] = str(result)
                log.warning(
                    "PublisherWorker: %s failed for drop %s: %s",
                    platform, entry.get("drop_id"), result,
                )
            else:
                platform_results[platform] = {**result, "status": "posted"}

        return platform_results, platform_errors

    # ── Platform-specific dispatchers ────────────────────────────
    async def _call_tiktok(
        self, media_type: str, confession: str, media_url: str | None
    ):
        if media_type == "video":
            if not media_url:
                raise ValueError("Video drop missing media_url.")
            return await tiktok_publisher.post_video(
                video_url=media_url, confession=confession,
            )
        if media_type == "image":
            if not media_url:
                raise ValueError("Image drop missing media_url.")
            return await tiktok_publisher.post_image(
                image_url=media_url, confession=confession,
            )
        # text
        if not confession.strip():
            raise ValueError("Text drop has no confession content.")
        return await tiktok_publisher.post_text(confession=confession)

    async def _call_facebook(
        self, media_type: str, confession: str, media_url: str | None, teaser_url: str | None,
        drop_id: str | None = None,
    ):
        if teaser_url:
            drop_link = f"{settings.BASE_URL}/drop/{drop_id}" if drop_id else None
            return await facebook_publisher.post_image(
                image_url=teaser_url, confession=confession,
                drop_link=drop_link, drop_id=drop_id,
            )
        if media_type == "video":
            if not media_url:
                raise ValueError("Video drop missing media_url.")
            return await facebook_publisher.post_video(
                video_url=media_url, confession=confession,
            )
        if media_type == "image":
            if not media_url:
                raise ValueError("Image drop missing media_url.")
            return await facebook_publisher.post_image(
                image_url=media_url, confession=confession,
            )
        # text
        if not confession.strip():
            raise ValueError("Text drop has no confession content.")
        return await facebook_publisher.post_text(confession=confession)

    async def _call_instagram(
        self, media_type: str, confession: str, media_url: str | None, teaser_url: str | None
    ):
        if teaser_url:
            # The teaser image also solves Instagram's "no text-only posts"
            # limitation — text drops now have something to post.
            return await instagram_publisher.post_image(
                image_url=teaser_url, confession=confession,
            )
        if media_type == "video":
            if not media_url:
                raise ValueError("Video drop missing media_url.")
            return await instagram_publisher.post_video(
                video_url=media_url, confession=confession,
            )
        if media_type == "image":
            if not media_url:
                raise ValueError("Image drop missing media_url.")
            return await instagram_publisher.post_image(
                image_url=media_url, confession=confession,
            )
        # text — Instagram does not support text-only posts
        return await instagram_publisher.post_text(confession=confession)

    async def _call_instagram_spaced(
        self, db, media_type: str, confession: str, media_url: str | None, card_url: str | None
    ):
        """One Instagram post per INSTAGRAM_POST_GAP_MINUTES; a drop inside the gap is held for its end."""
        gap = timedelta(minutes=max(0, settings.INSTAGRAM_POST_GAP_MINUTES))
        now = _now()
        previous = self._ig_claimed_at
        if previous and now - previous < gap:
            raise InstagramSpaced(previous + gap)
        self._ig_claimed_at = now
        recent = await db["publisher_queue"].find_one(
            {"platforms.instagram.status": "posted", "processed_at": {"$gte": now - gap}},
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
            return await self._call_instagram(media_type, confession, media_url, card_url)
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
        self, media_type: str, confession: str, media_url: str | None, teaser_url: str | None, drop_id: str | None
    ):
        link = f"https://anonixx.com/drop/{drop_id}" if drop_id else "https://anonixx.com"
        # The teaser card, else the image itself; a video without a card goes out as text + link.
        image = teaser_url or (media_url if media_type == "image" else None)
        if not image and not confession.strip():
            raise ValueError("Drop has no text or image for X.")
        return await x_publisher.post(confession=confession, link=link, image_url=image)


# ── Singleton ────────────────────────────────────────────────────
publisher_worker = PublisherWorker()
