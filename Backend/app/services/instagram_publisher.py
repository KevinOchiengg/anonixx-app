"""Posts drops to the Anonixx Instagram account (Graph API v27.0): images, and videos as Reels.
Text-only isn't possible (raises PlatformSkipped). Create a container, wait for video
processing, then publish. Needs INSTAGRAM_ACCOUNT_ID and the Facebook Page token."""

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import httpx

from app.config import settings
from app.services import meta_token
from app.services.caption_engine import build_caption
from app.services.social_post import CHECK_DELAYS, OnSend, PublishUnconfirmed, send_once

log = logging.getLogger(__name__)

GRAPH_API_BASE          = "https://graph.facebook.com/v27.0"
VIDEO_STATUS_MAX_POLLS  = 60      # 60 × 5 s = 5 min max wait
VIDEO_STATUS_POLL_DELAY = 5       # seconds between polls


class PlatformSkipped(Exception):
    """Raised when a platform legitimately cannot handle this drop type."""


class InstagramPublisher:
    """Instagram publishing client."""

    def __init__(self):
        self._timeout = httpx.Timeout(60.0)

    # ── Auth helpers ─────────────────────────────────────────────
    @property
    def _token(self) -> str:
        return meta_token.current()   # the same key as Facebook

    @property
    def _ig_id(self) -> str:
        return settings.INSTAGRAM_ACCOUNT_ID

    def is_configured(self) -> bool:
        return bool(
            self._token  and self._token  not in ("", "your-facebook-page-access-token-here")
            and self._ig_id and self._ig_id not in ("", "your-instagram-account-id-here")
        )

    def _require_configured(self):
        if not self.is_configured():
            raise RuntimeError(
                "Instagram publisher not configured. "
                "Set INSTAGRAM_ACCOUNT_ID and FACEBOOK_PAGE_ACCESS_TOKEN in .env"
            )

    # ── Text Post — not supported ─────────────────────────────────
    async def post_text(self, confession: str) -> dict:
        """Text-only posts aren't supported: raises PlatformSkipped (recorded as skipped)."""
        raise PlatformSkipped(
            "Instagram does not support text-only posts. "
            "Drop was posted to other configured platforms."
        )

    # ── Image Post ────────────────────────────────────────────────
    async def post_image(
        self,
        image_url:  str,
        confession: str = "",
        on_send:    OnSend = None,
    ) -> dict:
        """Post an image drop as an Instagram photo."""
        self._require_configured()
        await meta_token.prepare()

        creation_id = await self._create_image_container(image_url, confession)
        return await self._publish_container(creation_id, on_send)

    # ── Video / Reel Post ─────────────────────────────────────────
    async def post_video(
        self,
        video_url:  str,
        confession: str = "",
        on_send:    OnSend = None,
    ) -> dict:
        """Post a video as a Reel, once processing finishes."""
        self._require_configured()
        await meta_token.prepare()

        creation_id = await self._create_video_container(video_url, confession)
        await self._wait_for_video_ready(creation_id)
        return await self._publish_container(creation_id, on_send)

    # ── Step 1a: create image container ──────────────────────────
    async def _create_image_container(
        self,
        image_url:  str,
        confession: str,
    ) -> str:
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            res = await client.post(
                f"{GRAPH_API_BASE}/{self._ig_id}/media",
                params={"access_token": self._token},
                json={
                    "image_url": image_url,
                    "caption":   build_caption(confession, platform="instagram"),
                },
            )

        data = res.json()
        if res.status_code not in (200, 201) or "error" in data:
            err = data.get("error", {})
            raise RuntimeError(
                f"Instagram image container creation failed: "
                f"({err.get('code')}) {err.get('message', data)}"
            )
        return data["id"]

    # ── Step 1b: create video container (Reel) ────────────────────
    async def _create_video_container(
        self,
        video_url:  str,
        confession: str,
    ) -> str:
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            res = await client.post(
                f"{GRAPH_API_BASE}/{self._ig_id}/media",
                params={"access_token": self._token},
                json={
                    "video_url":  video_url,
                    "media_type": "REELS",
                    "caption":    build_caption(confession, platform="instagram"),
                },
            )

        data = res.json()
        if res.status_code not in (200, 201) or "error" in data:
            err = data.get("error", {})
            raise RuntimeError(
                f"Instagram video container creation failed: "
                f"({err.get('code')}) {err.get('message', data)}"
            )
        return data["id"]

    # ── Step 2: poll until video container is ready ───────────────
    async def _wait_for_video_ready(self, creation_id: str):
        """Wait for a media container to finish. RuntimeError on timeout."""
        for attempt in range(VIDEO_STATUS_MAX_POLLS):
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                res = await client.get(
                    f"{GRAPH_API_BASE}/{creation_id}",
                    params={
                        "fields":       "status_code",
                        "access_token": self._token,
                    },
                )

            data        = res.json()
            status_code = data.get("status_code", "")

            if status_code == "FINISHED":
                return
            if status_code == "ERROR":
                raise RuntimeError(
                    f"Instagram video container errored during processing "
                    f"(creation_id={creation_id})."
                )

            log.debug(
                "InstagramPublisher: container %s status=%s (attempt %d/%d)",
                creation_id, status_code, attempt + 1, VIDEO_STATUS_MAX_POLLS,
            )
            await asyncio.sleep(VIDEO_STATUS_POLL_DELAY)

        raise RuntimeError(
            f"Instagram video container {creation_id} did not finish "
            f"within {VIDEO_STATUS_MAX_POLLS * VIDEO_STATUS_POLL_DELAY}s."
        )

    # ── Step 3: publish container ─────────────────────────────────
    async def _publish_container(self, creation_id: str, on_send: OnSend = None) -> dict:
        since = datetime.now(timezone.utc) - timedelta(minutes=1)
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            try:
                res = await send_once(
                    client, f"{GRAPH_API_BASE}/{self._ig_id}/media_publish", on_send=on_send,
                    params={"access_token": self._token}, json={"creation_id": creation_id},
                )
            except PublishUnconfirmed:
                if await self._is_published(client, creation_id):
                    return {**await self._newest_post(client, since), "status": "posted"}
                raise

        data = res.json()
        if res.status_code not in (200, 201) or "error" in data:
            err = data.get("error", {})
            raise RuntimeError(
                f"Instagram media_publish failed: "
                f"({err.get('code')}) {err.get('message', data)}"
            )
        media_id = data.get("id")
        return {"post_id": media_id, "url": await self._permalink(media_id), "status": "posted"}

    async def _is_published(self, client: httpx.AsyncClient, creation_id: str) -> bool:
        """Whether a container went live, for when the publish reply was lost."""
        for delay in CHECK_DELAYS:
            await asyncio.sleep(delay)
            try:
                res = await client.get(
                    f"{GRAPH_API_BASE}/{creation_id}",
                    params={"fields": "status_code", "access_token": self._token},
                )
                if res.json().get("status_code") == "PUBLISHED":
                    return True
            except (httpx.HTTPError, ValueError):
                log.warning("Instagram: couldn't check container %s", creation_id)
        return False

    async def _newest_post(self, client: httpx.AsyncClient, since: datetime) -> dict:
        """Id and link of the account's newest post, if it was made after `since`."""
        try:
            res = await client.get(
                f"{GRAPH_API_BASE}/{self._ig_id}/media",
                params={"fields": "id,permalink,timestamp", "limit": 1, "access_token": self._token},
            )
            row = res.json()["data"][0]
            if datetime.strptime(row["timestamp"], "%Y-%m-%dT%H:%M:%S%z") >= since:
                return {"post_id": row["id"], "url": row.get("permalink")}
        except (httpx.HTTPError, ValueError, KeyError, IndexError):
            log.warning("Instagram: post is live but its link couldn't be read")
        return {"post_id": None, "url": None}

    async def _permalink(self, media_id: str | None) -> str | None:
        if not media_id:
            return None
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                res = await client.get(
                    f"{GRAPH_API_BASE}/{media_id}",
                    params={"fields": "permalink", "access_token": self._token},
                )
            return res.json().get("permalink")
        except Exception:
            return None

    async def posts_left(self) -> int | None:
        """Posts the account can still publish in the rolling 24 hours (Instagram's own cap)."""
        if not self.is_configured():
            return None
        try:
            await meta_token.prepare()
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                res = await client.get(
                    f"{GRAPH_API_BASE}/{self._ig_id}/content_publishing_limit",
                    params={"fields": "config,quota_usage", "access_token": self._token},
                )
            row = (res.json().get("data") or [{}])[0]
            total = (row.get("config") or {}).get("quota_total")
            return None if total is None else max(0, total - (row.get("quota_usage") or 0))
        except Exception:
            return None


# ── Singleton ────────────────────────────────────────────────────
instagram_publisher = InstagramPublisher()
