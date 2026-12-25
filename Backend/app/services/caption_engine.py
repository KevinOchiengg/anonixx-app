"""Captions for drops posted to Anonixx's social accounts: the drop's own caption, then our link
(Facebook a short link to the drop, X the drop's link, elsewhere plain anonixx.com). No added hooks, calls to action or hashtags."""

from typing import Literal

Platform = Literal["tiktok", "facebook", "instagram", "x"]

_LIMITS = {"tiktok": 2200, "instagram": 2200, "facebook": 63206}
_X_LINK_CHARS = 23   # X counts every link as 23 characters


def build_caption(confession: str, platform: Platform, link: str = "anonixx.com") -> str:
    """Caption for `platform`, within its length limit."""
    text = (confession or "").strip()
    if platform == "x":
        room = 280 - _X_LINK_CHARS - 2
        if len(text) > room:
            text = text[: room - 1].rstrip() + "…"
        return f"{text}\n\n{link}" if text else link
    limit = _LIMITS.get(platform, 2200)
    text = text[: limit - len(link) - 2].rstrip()
    return f"{text}\n\n{link}" if text else link
