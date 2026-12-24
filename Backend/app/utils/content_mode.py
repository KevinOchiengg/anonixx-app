"""Content modes. safe: app store builds, crawlers and signed-in users who haven't confirmed 18+
(no mature posts). full: the website for age-verified members and for guests, who confirm 18+ on the
post itself (blurred until then). Crawlers never get mature posts, so Google doesn't index them;
guests also never get member media that is still waiting for review."""
import re
from typing import Optional

from app.utils.search_safety import fold


# Anything the filter matches is auto-marked `mature`. Deliberately conservative:
# a false positive only hides a post from the app/SEO surfaces.
_MATURE_WORDS = [
    "sex", "sexy", "sexual", "nudes?", "naked", "horny", "orgasms?", "erotic", "kinky", "fetish\\w*", "bdsm",
    "f[uv]c?k\\w*", "fck\\w*", "fuk\\w*", "cocks?", "dicks?", "puss(?:y|ies)", "boobs?", "tits?",
    "blowjobs?", "handjobs?", "anal", "threesomes?", "cum", "cumming", "masturbat\\w*",
    "porn\\w*", "strippers?", "orgy", "orgies", "onlyfans", "shemales?", "xxx", "nsfw",
    "kuma", "mboo", "kutomba\\w*",
]
# Matched on folded text (lower case, "s3x" -> "sex", "f u c k" -> "fuck"), so spelling tricks don't slip past.
_MATURE_RE = re.compile(r"\b(?:" + "|".join(_MATURE_WORDS) + r")\b")

SAFE_FILTER = {"sensitivity": {"$ne": "mature"}}
GUEST_FILTER = {"media_review": {"$ne": "pending"}}

_CRAWLER_RE = re.compile(
    r"bot|crawl|spider|slurp|google-|mediapartners|bingpreview|facebookexternalhit|embedly|preview|lighthouse|headless",
    re.IGNORECASE,
)


def is_crawler(user_agent: Optional[str]) -> bool:
    return not user_agent or bool(_CRAWLER_RE.search(user_agent))


def classify_sensitivity(*texts: Optional[str], marked_mature: bool = False) -> str:
    if marked_mature:
        return "mature"
    for t in texts:
        if t and _MATURE_RE.search(fold(t)):
            return "mature"
    return "general"


def mature_allowed(mode_header: Optional[str], user_doc: Optional[dict], user_agent: Optional[str] = None) -> bool:
    """Members need age_verified; a guest (no user_doc) needs a real browser, passed as `user_agent`."""
    if (mode_header or "").strip().lower() != "full":
        return False
    if user_doc:
        return bool(user_doc.get("age_verified"))
    return user_agent is not None and not is_crawler(user_agent)


def apply_content_mode(query: dict, allow_mature: bool, guest: bool = False) -> dict:
    """Return `query` with the safe filter AND-ed in unless mature is allowed (guests: no unreviewed media)."""
    extra = SAFE_FILTER if not allow_mature else GUEST_FILTER if guest else None
    if not extra:
        return query
    return {"$and": [query, extra]} if query else dict(extra)


def socials_safe(drop: dict) -> bool:
    """Whether a drop may go to Anonixx's public social pages. Link-up (hookup)
    and mature drops never do, whatever the poster ticked."""
    return drop.get("kind") != "hookup" and drop.get("sensitivity") != "mature"


def socials_allowed(drop: dict) -> bool:
    """socials_safe, except an admin's own 18+ drop may go out when the admin switched it on."""
    return socials_safe(drop) or (bool(drop.get("is_admin_drop")) and drop.get("kind") != "hookup")


# Member photos and videos are held as mature (hidden from guests, the app stores and Google) until an
# admin checks them: captions alone can't tell an explicit video from a clean one. media_review is
# "pending" until checked, then "safe" or "adult". Official drops are trusted and skip it.
REVIEW_PENDING, REVIEW_SAFE, REVIEW_ADULT = "pending", "safe", "adult"


def needs_media_review(drop: dict) -> bool:
    return not drop.get("is_admin_drop") and bool(drop.get("media_url") or drop.get("images"))


def hold_for_review(drop: dict) -> dict:
    """Marks a new member drop with a photo or video as mature until it's checked."""
    if needs_media_review(drop):
        drop["media_review"] = REVIEW_PENDING
        drop["sensitivity"] = "mature"
    return drop


def held(drop: dict) -> bool:
    return drop.get("media_review") in (REVIEW_PENDING, REVIEW_ADULT)


# Showcase lists (Confessions, places) and a new visitor's first drop hold a higher bar than the
# feed: no explicit words the 18+ filter missed, no shouting adverts, no "hmu / DM me" asks and
# no members advertising Anonixx itself.
_SOLICITING = re.compile(r"\b(?:wanna have (?:some )?fun|hmu|dm me|inbox me)\b")
_PROMPT = re.compile(r"\bconfess\b")  # "Confess the ..." prompts ask; they don't confess


def showcase_ok(drop: dict) -> bool:
    text = drop.get("confession") or ""
    folded = fold(text)
    if classify_sensitivity(text) == "mature" or _SOLICITING.search(folded) or _PROMPT.search(folded):
        return False
    letters = [c for c in text if c.isalpha()]
    if len(letters) >= 20 and sum(c.isupper() for c in letters) > len(letters) / 2:
        return False
    return bool(drop.get("is_admin_drop")) or "anonixx" not in folded
