"""The square card of a drop's words: X's picture, the preview, and what goes out when a video can't be made."""
import asyncio
import io
import logging
from typing import Optional

import httpx
from PIL import Image

from app.services.social_still import words_card
from app.utils import r2_storage

log = logging.getLogger(__name__)

VERSION = 4   # raise it when the card's look changes
FOLDER = "anonixx/drop_teasers"


async def _fetch_picture(url: str) -> Optional[Image.Image]:
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(url)
            res.raise_for_status()
            return Image.open(io.BytesIO(res.content)).convert("RGB")
    except Exception as e:
        log.warning("Drop card: couldn't fetch %s: %s", url, e)
        return None


def _is_card(url: Optional[str]) -> bool:
    return FOLDER in (url or "")


async def generate_teaser_card(drop: dict) -> bytes:
    """The card as a JPEG, over the drop's own picture (blurred) when it has one."""
    picture = drop.get("card_image_url")
    backdrop = await _fetch_picture(picture) if picture and not _is_card(picture) else None
    card = await asyncio.to_thread(words_card, drop.get("confession"), backdrop)
    buf = io.BytesIO()
    card.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def upload_teaser_card(image_bytes: bytes, drop_id: str) -> Optional[str]:
    if not r2_storage.is_configured():
        return None
    try:
        return r2_storage.upload_bytes_at(f"{FOLDER}/{drop_id}-v{VERSION}.jpg", image_bytes, "image/jpeg")
    except Exception as e:
        log.warning("Drop card: upload failed for drop %s: %s", drop_id, e)
        return None


def is_current(url: Optional[str]) -> bool:
    """False for a card in an older look. A drop's own picture always counts."""
    return bool(url) and (not _is_card(url) or url.split("?")[0].endswith(f"-v{VERSION}.jpg"))
