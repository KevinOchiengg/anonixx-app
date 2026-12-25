"""Short tracked links for posts on Anonixx's own pages: anonixx.com/s/<code> opens the drop, and the
code shows in Visitors as the campaign. The website resolves it (Web/app/s/[code]/route.ts)."""

import secrets
from datetime import datetime, timezone
from urllib.parse import urlencode

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"   # no 0/o or 1/i/l
CODE_LENGTH = 4
SITE = "anonixx.com"


async def short_link(db, drop_id: str, platform: str, entry_id: ObjectId) -> str:
    """The link for one post. A retry of the same queue entry gets the same link."""
    made = await db["social_links"].find_one({"entry_id": entry_id, "platform": platform})
    while not made:
        link = {
            "_id": "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH)),
            "entry_id": entry_id, "platform": platform, "drop_id": drop_id,
            "created_at": datetime.now(timezone.utc),
        }
        try:
            await db["social_links"].insert_one(link)
            made = link
        except DuplicateKeyError:
            continue
    return f"{SITE}/s/{made['_id']}"


def drop_link(drop_id: str, platform: str) -> str:
    """The drop's own address, tagged with the platform it was posted on."""
    tags = urlencode({"utm_source": platform, "utm_medium": "post", "utm_campaign": drop_id})
    return f"https://{SITE}/drop/{drop_id}?{tags}"
