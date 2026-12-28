"""Posts drops to the Anonixx Facebook Page (Graph API v27.0): text, image or video.
Needs FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN (see meta_token.py)."""

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import httpx

from app.config import settings
from app.services import meta_token
from app.services.caption_engine import build_caption
from app.services.social_post import CHECK_DELAYS, OnSend, PublishUnconfirmed, send_once

log = logging.getLogger(__name__)

GRAPH_API_BASE = "https://graph.facebook.com/v27.0"
CLOCK_SKEW = timedelta(minutes=1)
COMMENT_DELAYS = (3, 20, 60)   # a new video can take a moment before it accepts comments


class FacebookPublisher:
    """Facebook Page publishing client."""

    def __init__(self):
        self._timeout = httpx.Timeout(60.0)  # video uploads can be slow

    # ── Auth helpers ─────────────────────────────────────────────
    @property
    def _token(self) -> str:
        return meta_token.current()

    @property
    def _page_id(self) -> str:
        return settings.FACEBOOK_PAGE_ID

    def is_configured(self) -> bool:
        return bool(
            self._token   and self._token   not in ("", "your-facebook-page-access-token-here")
            and self._page_id and self._page_id not in ("", "your-facebook-page-id-here")
        )

    def _require_configured(self):
        if not self.is_configured():
            raise RuntimeError(
                "Facebook publisher not configured. "
                "Set FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN in .env"
            )

    # ── Posts ─────────────────────────────────────────────────────
    async def post_text(self, confession: str, on_send: OnSend = None) -> dict:
        """Post a text confession to the Facebook Page feed."""
        caption = build_caption(confession, platform="facebook")
        return await self._post("feed", {"message": caption}, caption, "text post", on_send)

    async def post_image(self, image_url: str, confession: str = "", on_send: OnSend = None) -> dict:
        """Post an image (a photo, or the teaser card of a text drop)."""
        caption = build_caption(confession, platform="facebook")
        return await self._post("photos", {"url": image_url, "caption": caption}, caption, "image post", on_send)

    async def post_video(self, video_url: str, confession: str = "", on_send: OnSend = None) -> dict:
        """Post a video (Facebook fetches it from the URL)."""
        caption = build_caption(confession, platform="facebook")
        return await self._post("videos", {"file_url": video_url, "description": caption}, caption, "video post", on_send)

    # ── The link, as the first comment ────────────────────────────
    async def can_comment(self) -> bool:
        return await meta_token.can_comment()

    async def comment(self, thread_id: str, text: str) -> bool:
        """Comment as the Page. A lost reply isn't sent again, so the link never shows twice."""
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            for delay in COMMENT_DELAYS:
                await asyncio.sleep(delay)
                try:
                    res = await send_once(
                        client, f"{GRAPH_API_BASE}/{thread_id}/comments",
                        params={"access_token": self._token}, json={"message": text},
                    )
                except (PublishUnconfirmed, httpx.HTTPError):
                    log.warning("Facebook: no answer when commenting on %s", thread_id)
                    return False
                if res.status_code < 300:
                    return True
                log.warning("Facebook: comment on %s refused [%s]: %s", thread_id, res.status_code, res.text[:300])
        return False

    async def _post(self, edge: str, body: dict, caption: str, context: str, on_send: OnSend) -> dict:
        self._require_configured()
        await meta_token.prepare()
        since = datetime.now(timezone.utc) - CLOCK_SKEW
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            try:
                res = await send_once(
                    client, f"{GRAPH_API_BASE}/{self._page_id}/{edge}", on_send=on_send,
                    params={"access_token": self._token}, json=body,
                )
            except PublishUnconfirmed:
                live = await self._find_live(client, edge, caption, since)
                if live:
                    return live
                raise
        return self._parse(res, context)

    async def _find_live(self, client: httpx.AsyncClient, edge: str, caption: str, since: datetime) -> dict | None:
        """The post with this caption made after `since`, if it reached the Page."""
        listing, text = ("videos", "description") if edge == "videos" else ("published_posts", "message")
        for delay in CHECK_DELAYS:
            await asyncio.sleep(delay)
            try:
                res = await client.get(
                    f"{GRAPH_API_BASE}/{self._page_id}/{listing}",
                    params={"fields": f"id,{text},created_time,permalink_url", "limit": 10, "access_token": self._token},
                )
                for row in res.json().get("data") or []:
                    made = datetime.strptime(row["created_time"], "%Y-%m-%dT%H:%M:%S%z")
                    if made >= since and (row.get(text) or "").strip() == caption.strip():
                        link = row.get("permalink_url") or ""
                        url = f"https://www.facebook.com{link}" if link.startswith("/") else link or None
                        return {"post_id": row["id"], "thread_id": row["id"], "url": url, "status": "posted"}
            except (httpx.HTTPError, ValueError, KeyError):
                log.warning("Facebook: couldn't check whether a post went live")
        return None

    # ── Internal ──────────────────────────────────────────────────
    def _parse(self, res: httpx.Response, context: str) -> dict:
        data = res.json()
        if res.status_code not in (200, 201) or "error" in data:
            err = data.get("error", {})
            raise RuntimeError(
                f"Facebook {context} failed [{res.status_code}]: "
                f"({err.get('code')}) {err.get('message', data)}"
            )
        # feed: {"id": "page_post"}; photos: {"id": photo, "post_id": "page_post"}; videos: {"id": video}
        post_id = data.get("id")
        if context == "video post":
            url = f"https://www.facebook.com/{self._page_id}/videos/{post_id}"
        else:
            url = f"https://www.facebook.com/{data.get('post_id') or post_id}"
        return {"post_id": post_id, "thread_id": data.get("post_id") or post_id, "url": url, "status": "posted"}


# ── Singleton ────────────────────────────────────────────────────
facebook_publisher = FacebookPublisher()
