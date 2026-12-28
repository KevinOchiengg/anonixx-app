"""Captions for drops posted to Anonixx's social accounts: the drop's own words and nothing else. Our link lives in
each page's bio, and in the first comment on Facebook. Telegram writes its own (telegram_publisher.py)."""

from typing import Literal

Platform = Literal["tiktok", "facebook", "instagram", "x"]

_LIMITS = {"tiktok": 2200, "instagram": 2200, "facebook": 63206, "x": 280}


def build_caption(confession: str, platform: Platform) -> str:
    """The drop's words, within the platform's length limit."""
    text, limit = (confession or "").strip(), _LIMITS[platform]
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"
