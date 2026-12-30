from fastapi import APIRouter, Depends, HTTPException, Query, Header
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
import httpx
import base64
import json
import logging
import random
import re
import asyncio
import math
import time

from app.database import get_database
from app.dependencies import get_current_user_id, get_optional_user_id, is_super_admin_user, require_super_admin
from app.config import settings
from app.utils.coin_service import debit_coins, credit_coins
from app.utils.location import build_location, build_feed_location_filter, build_location_search_filter
from app.utils.contact_filter import contains_contact_info, CONTACT_INFO_ERROR
from app.utils.moderation import violates_policy, MODERATION_ERROR
from app.services.confession_writer import MONEY as CLARITY_MONEY
from app.services.share_file import shareable as share_file_ok
from app.utils.ad_targeting import drop_interests
from app.utils.content_mode import classify_sensitivity, mature_allowed, apply_content_mode, socials_safe, socials_allowed, hold_for_review, held
from app.utils.fingerprint import fingerprint_hash
from app.utils.feed_mix import (
    fetch_mixed, keep_rhythm, reslot, not_promoted, first_page_extras, apply_first_page_extras,
)
from app.utils import ranker, sound_match, taste
from app.utils.notifications import send_push_notification as send_template_push
from app.tasks import scheduled_publisher
from app.utils import stream
from app.utils.countries import country_from_header, known_country
from app.utils.discovery import VISIBLE as DISCOVERY_VISIBLE, fresh as discovery_fresh
from app.utils.search_lexicon import detect_topics, place_from_area
from app.utils import activity
from app.websockets.comments import (
    emit_new_comment, emit_comment_liked, emit_comment_pinned, emit_comment_unpinned, emit_comment_deleted,
)
from app.websockets.chat import emit_new_message, emit_messages_seen, emit_message_deleted, emit_chat_event

router = APIRouter(prefix="/drops", tags=["Drops"])
log = logging.getLogger(__name__)

# @mentions in comments (plain text). The client parses them the same way.
MENTION_RE = re.compile(r'@([A-Za-z0-9_.]{2,30})')

DROP_PRICE_USD = 2.00
GROUP_DROP_PRICE_USD = 3.00

# Official drops: posted by admins as "Anonixx", free to post, never unlockable.
ADMIN_DROP_NAME = "Anonixx"
# Drops don't expire on a timer. The first unlock starts a grace period, then
# tasks/drop_cleanup.py deletes the drop. Chats keep a copy of the text.
UNLOCKED_GRACE_DAYS = 7
NIGHT_MODE_START = 22  # 10pm
NIGHT_MODE_END = 3     # 3am

# ── Economy ──────────────────────────────────────────────────────
#   post    3 coins  (poster, free for premium)
#   unlock  6 coins  (unlocker, free for premium)
#   reward  none     (see UNLOCK_REWARD_COINS)
DROP_POST_COST         = 3    # charged on BOTH /drops and /posts creation —
                              # charging only one leaves the other a free bypass
UNLOCK_REWARD_COINS    = 0    # poster reward disabled for now; raise to re-enable. flat, replaces the old percentage share

# ── Premium perks ────────────────────────────────────────────────
# Unlock cost follows the unlocker's premium; reward and grace follow the poster's.
PREMIUM_UNLOCK_COST          = 0    # vs COINS_UNLOCK_COST — premium unlocks are free
PREMIUM_UNLOCK_REWARD_COINS  = 0    # vs UNLOCK_REWARD_COINS
PREMIUM_UNLOCKED_GRACE_DAYS  = 14   # vs UNLOCKED_GRACE_DAYS (7)

# ==================== REQUEST MODELS ====================

# Confession types. Keep in sync with CARD_INTENTS in DropCardRenderer.jsx.
VALID_INTENTS = [
    "meet-me",                # "Meet Me"                — dating, real relationship
    "skeleton-in-the-closet", # "Skeleton In The Closet" — confessions, no specific audience, default
    "just-tonight",           # "Just Tonight"           — casual, no strings attached
    "the-exchange",           # "The Exchange"           — paid/transactional arrangement, 18+
]

# Older drops may still use the pre-2026-09-10 ids (scripts/migrate_intent_ids.py).

# Display labels (match CARD_INTENTS). Labels can change freely; ids can't.
INTENT_LABELS = {
    "meet-me":                "Meet Me",
    "skeleton-in-the-closet": "Skeleton In The Closet",
    "just-tonight":           "Just Tonight",
    "the-exchange":           "The Exchange",
}

# Feed card categories. Hookups are always "linkup"; a confession's author may pick one of
# CONFESSION_CATEGORIES, otherwise it's worked out from their topics and words (drop_category).
CONFESSION_CATEGORIES = ("curiosity", "vulnerable")
_VULNERABLE_TOPICS = {"heartbreak", "regret", "betrayal", "anger", "relief", "confusion", "growth", "family"}
_VULNERABLE_WORDS = re.compile(
    r"\b(cry|cried|crying|tears|hurt|hurts|hurting|alone|lonely|loneliness|scared|afraid|depress\w*|anxious|anxiety"
    r"|heartbr\w*|broke my heart|ashamed|shame|guilt\w*|grief|griev\w*|numb|empty inside|miss (?:him|her|them|you)"
    r"|lost my|healing|forgive)\b",
    re.IGNORECASE,
)


def drop_category(drop: dict) -> str:
    """curiosity | vulnerable | linkup, for the feed card's label and action."""
    if drop.get("kind") == "hookup":
        return "linkup"
    picked = drop.get("category")
    if picked in CONFESSION_CATEGORIES:
        return picked
    if _VULNERABLE_TOPICS & set(drop.get("topics") or []):
        return "vulnerable"
    if _VULNERABLE_WORDS.search(drop.get("confession") or ""):
        return "vulnerable"
    return "curiosity"


class DropPollInput(BaseModel):
    question: str
    options: List[str]  # 2–4 items
    # A picture poll: two photos side by side, or one photo already split down the middle.
    # Left is option A, right is option B.
    images: Optional[List[str]] = None


class DropVoteRequest(BaseModel):
    option_index: int


HOOKUP_GENDERS = ("woman", "man", "other")
HOOKUP_LOOKING = ("woman", "man", "anyone")
HOOKUP_VIBES = (
    "company", "friendship", "dating", "casual", "discreet", "adventure",
    # the guided form's "What I'm looking for" (shown as-is on Rooms, so they read as words)
    "romance", "intimacy", "spontaneous", "on our terms",
)
# The guided form's "When I'd like to meet". Each sets how long the post stays discoverable.
HOOKUP_MEET_WHEN = {"asap": "tonight", "today": "tonight", "tonight": "tonight", "week": "week", "flexible": "flexible"}
APPEARANCE_MAX = 60
# Guided answers kept on the hookup block for feed tags. The private "secret" answer isn't stored.
HOOKUP_CRAVINGS = ("warmth", "attention", "intimacy", "chemistry", "companionship")
HOOKUP_TRAITS = ("sweet", "playful", "shy", "adventurous", "affectionate", "bold", "curious", "calm")
HOOKUP_HOSTING = ("can_host", "can_travel", "either", "decide")
HOOKUP_TONES = ("vulnerable", "playful", "mysterious", "direct")


class GuidedDetails(BaseModel):
    craving: Optional[str] = None          # one of HOOKUP_CRAVINGS, or "custom"
    craving_custom: Optional[str] = None
    traits: Optional[List[str]] = None
    hosting: Optional[str] = None
    public_first: Optional[bool] = None
    tone: Optional[str] = None
    want: Optional[str] = None             # optional clarity line, "what I want"
    dont_want: Optional[str] = None        # optional clarity line, "what I don't"
    appearance: Optional[str] = None       # optional, how they'd recognise you ("tall, curly hair")
    meet_when: Optional[str] = None        # one of HOOKUP_MEET_WHEN
    ai_generated: bool = False
    edited: bool = False


# The two clarity lines are short free text shown with the hookup (not yet
# rendered on the feed card), so they get the same gates as the confession.
CLARITY_MAX = 120


def _clean_clarity(text: Optional[str]) -> Optional[str]:
    t = re.sub(r"\s+", " ", (text or "").strip())[:CLARITY_MAX] or None
    if not t:
        return None
    if contains_contact_info(t):
        raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
    if violates_policy(t):
        raise HTTPException(status_code=400, detail=MODERATION_ERROR)
    if CLARITY_MONEY.search(t):
        raise HTTPException(status_code=400, detail="Leave money and gifts out of it. On Anonixx nobody pays for company.")
    return t


class HookupDetails(BaseModel):
    age: int
    gender: Optional[str] = None
    area: str
    looking_for: Optional[str] = None
    age_min: Optional[int] = None
    age_max: Optional[int] = None
    vibes: Optional[List[str]] = None
    guided: Optional[GuidedDetails] = None
    fresh_window: Optional[str] = None   # tonight | weekend | week | flexible (see FRESH_WINDOWS)


def clean_guided(g: Optional["GuidedDetails"]) -> Optional[dict]:
    if not g:
        return None
    custom = re.sub(r"\s+", " ", (g.craving_custom or "").strip())[:40] or None
    if custom and (contains_contact_info(custom) or violates_policy(custom)):
        raise HTTPException(status_code=400, detail=MODERATION_ERROR)
    craving = g.craving if g.craving in HOOKUP_CRAVINGS else ("custom" if custom else None)
    return {
        "craving": craving,
        "craving_custom": custom if craving == "custom" else None,
        "traits": [t for t in dict.fromkeys(g.traits or []) if t in HOOKUP_TRAITS][:3],
        "hosting": g.hosting if g.hosting in HOOKUP_HOSTING else None,
        "public_first": bool(g.public_first),
        "tone": g.tone if g.tone in HOOKUP_TONES else None,
        "want": _clean_clarity(g.want),
        "dont_want": _clean_clarity(g.dont_want),
        "appearance": _clean_clarity((g.appearance or "")[:APPEARANCE_MAX]),
        "meet_when": g.meet_when if g.meet_when in HOOKUP_MEET_WHEN else None,
        "ai_generated": bool(g.ai_generated),
        "edited": bool(g.edited),
    }


def hookup_place(hookup: Optional[dict], user: Optional[dict], x_country: Optional[str] = None) -> Optional[dict]:
    """Structured place for a hookup post sent without one (see create_drop)."""
    place = place_from_area((hookup or {}).get("area") or "")
    if place:
        return place
    user = user or {}
    if user.get("location_county") or user.get("location_country"):
        return {
            "country": known_country(user.get("location_country")) or user.get("location_country") or None,
            "county": user.get("location_county") or None,
            "sub_county": user.get("location_sub_county") or None,
            "estate": None,
        }
    country = country_from_header(x_country) or known_country(user.get("detected_country"))
    return {"country": country, "county": None, "sub_county": None, "estate": None} if country else None


def sound_text(confession: Optional[str], hookup: Optional[dict]) -> str:
    """The words a drop's sound is matched to: the confession, else the hookup's own answers."""
    if confession and confession.strip():
        return confession
    return " ".join(str(v) for v in (hookup or {}).values() if isinstance(v, str))


def clean_hookup(h: "HookupDetails") -> dict:
    if h.age < 18 or h.age > 99:
        raise HTTPException(status_code=400, detail="You must be 18 or older to post a hookup confession.")
    area = (h.area or "").strip()[:60]
    if not area:
        raise HTTPException(status_code=400, detail="Add the area you are based in.")
    lo = h.age_min if h.age_min and h.age_min >= 18 else None
    hi = h.age_max if h.age_max and h.age_max <= 99 else None
    if lo and hi and lo > hi:
        lo, hi = hi, lo
    return {
        "age": h.age,
        "gender": h.gender if h.gender in HOOKUP_GENDERS else None,
        "area": area,
        "looking_for": h.looking_for if h.looking_for in HOOKUP_LOOKING else None,
        "age_min": lo,
        "age_max": hi,
        "vibes": [v for v in dict.fromkeys(h.vibes or []) if v in HOOKUP_VIBES][:4],
        "guided": clean_guided(h.guided),
        "fresh_window": h.fresh_window if h.fresh_window in FRESH_WINDOWS else "tonight",
    }


# How long a hookup post stays discoverable: (first run, renewal step, max). Only discovery
# ends; Rooms and chats are untouched.
FRESH_WINDOWS = {
    "tonight":  (timedelta(hours=12), timedelta(hours=12), timedelta(hours=48)),
    "weekend":  (None,                timedelta(days=3),   timedelta(days=14)),
    "week":     (timedelta(days=7),   timedelta(days=3),   timedelta(days=14)),
    "flexible": (timedelta(days=7),   timedelta(days=3),   timedelta(days=14)),
}


# Every hookup confession stays up this long, then deletes itself (tasks/drop_cleanup.py),
# refunding any Link Up the poster never answered.
HOOKUP_LIFETIME = timedelta(days=7)


def fresh_until(window: Optional[str], now: datetime) -> datetime:
    """When a new hookup post stops being discoverable (and is deleted): 7 days, whatever the window."""
    return now + HOOKUP_LIFETIME


# Smart trim: the video is stored untouched; clients play the chosen window and text overlays.
# Admin pin/boost (placement in utils/feed_mix.py).
PROMO_KINDS = ("pin", "boost")
PROMO_HOURS = (6, 24, 72, 168)

MAX_CLIP_SECONDS = 180
MIN_CLIP_SECONDS = 1
MAX_VIDEO_OVERLAYS = 10          # text and word stickers
MAX_CAPTION_LINES = 150          # auto-captions, timed lines
MAX_OVERLAY_CHARS = 80
OVERLAY_SIZES = ("s", "m", "l")
OVERLAY_STYLES = ("shadow", "dark", "coral", "light")
OVERLAY_KINDS = ("text", "sticker", "caption")


class VideoOverlayInput(BaseModel):
    text: str
    x: float = 0.5   # centre, 0–1 across the frame
    y: float = 0.5   # centre, 0–1 down the frame
    size: str = "m"
    style: str = "dark"
    kind: str = "text"
    at: Optional[float] = None      # seconds into the trimmed clip it appears (None: from the start)
    until: Optional[float] = None   # seconds into the trimmed clip it goes (None: to the end)


class VideoEditInput(BaseModel):
    start: float = 0
    end: float
    overlays: List[VideoOverlayInput] = []
    volume: float = 1               # the clip's own sound, 0–1


def own_file(url: str) -> bool:
    prefix = (settings.R2_PUBLIC_URL or "").rstrip("/") + "/"
    return len(prefix) > 1 and url.startswith(prefix)


def clean_video_edit(edit: Optional[VideoEditInput]) -> Optional[dict]:
    """Validates a video edit (trim window, text, captions, sound level); None if empty.

    Overlay times count from the first frame that plays.
    """
    if not edit:
        return None
    start = max(0.0, float(edit.start))
    end = float(edit.end)
    length = end - start
    if length < MIN_CLIP_SECONDS:
        raise HTTPException(status_code=400, detail="A trimmed video must be at least 1 second long.")
    if length > MAX_CLIP_SECONDS + 0.5:
        raise HTTPException(status_code=400, detail="Videos can play for 3 minutes at most. Trim it shorter.")

    overlays, plain, lines = [], 0, 0
    for o in edit.overlays:
        text = o.text.strip()[:MAX_OVERLAY_CHARS]
        if not text:
            continue
        kind = o.kind if o.kind in OVERLAY_KINDS else "text"
        if kind == "caption":
            lines += 1
        else:
            plain += 1
        if plain > MAX_VIDEO_OVERLAYS:
            raise HTTPException(status_code=400, detail=f"Up to {MAX_VIDEO_OVERLAYS} texts and stickers fit on one video.")
        if lines > MAX_CAPTION_LINES:
            raise HTTPException(status_code=400, detail="That's too many caption lines. Trim the video shorter.")
        if contains_contact_info(text):
            raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
        if violates_policy(text):
            raise HTTPException(status_code=400, detail=MODERATION_ERROR)
        item = {
            "text":  text,
            "x":     min(1.0, max(0.0, float(o.x))),
            "y":     min(1.0, max(0.0, float(o.y))),
            "size":  o.size if o.size in OVERLAY_SIZES else "m",
            "style": o.style if o.style in OVERLAY_STYLES else "dark",
        }
        if kind != "text":
            item["kind"] = kind
        if o.at is not None and o.at > 0.05:
            item["at"] = round(min(float(o.at), length), 2)
        if o.until is not None and o.until < length - 0.05:
            item["until"] = round(max(float(o.until), item.get("at", 0) + 0.2), 2)
        overlays.append(item)

    out = {"start": round(start, 2), "end": round(end, 2), "overlays": overlays}
    volume = round(min(1.0, max(0.0, float(edit.volume))), 2)
    if volume < 1:
        out["volume"] = volume
    return out


OFFER_DISCLOSURE = "Anonixx may earn a commission if you buy through this link."
class CreateDropRequest(BaseModel):
    kind: Optional[str] = None  # "hookup" | "confession"
    hookup: Optional[HookupDetails] = None
    confession: Optional[str] = None
    is_group: bool = False
    group_size: Optional[int] = None
    media_url: Optional[str] = None
    media_type: Optional[str] = None  # "image" | "video" | "voice"
    # Extra photo on a poll or voice drop (media_url holds the main content).
    image_url: Optional[str] = None
    # Multi-image post: 2-10 photos shown as swipeable slides. images[0] is copied to media_url
    # for single-image consumers.
    images: Optional[List[str]] = None
    target_user_id: Optional[str] = None  # private targeted drop
    intent: Optional[str] = None  # what the sender is open to
    sensitivity: Optional[str] = None  # "mature" if the author marks it; the server may also upgrade it
    sensitive: bool = False            # graphic or upsetting: blurred for everyone until tapped

    # Drop spec upgrade fields
    theme: Optional[str] = None                  # "desire" — only theme left
    mood_tag: Optional[str] = None               # "longing", "restless", …
    intensity: Optional[str] = None              # "soft" | "heavy" | "devastating"
    recognition_hint: Optional[str] = None       # one word, directed drops only
    # Share to Anonixx socials: None = default (auto), True = opt in, False = opt out.
    publisher_opt_in: Optional[bool] = None
    duration_seconds: Optional[float] = None     # voice drops
    waveform_data: Optional[List[float]] = None  # voice drops
    video_edit: Optional[VideoEditInput] = None  # video drops — trim window + text overlays
    cover_url: Optional[str] = None              # video drops — chosen cover frame (uploaded image)
    # Set by the Stream video pipeline (app/tasks/scheduled_publisher.py), never by a client:
    stream_uid: Optional[str] = None             # the published clip on Cloudflare Stream
    media_download_url: Optional[str] = None     # its MP4 copy, for the socials publishers
    paywall: Optional[dict] = None               # paid drops: {full_uid, full_hls} of the locked full video
    # Paid drop (super admin, Stream video only): coins to unlock, and the clear preview length.
    paywall_price: Optional[int] = None
    preview_seconds: Optional[int] = None
    # Admin video drops: guests watch the first GUEST_PREVIEW_SECONDS, then sign up to keep watching.
    guest_preview: bool = False
    # A track from the Sounds library played over the post (picked by the poster, or matched to the
    # words when left empty; sound_off = the poster chose none), and an admin pin/boost.
    sound_id: Optional[str] = None
    sound_auto: bool = False                     # the composer's automatic pick, left as it was
    sound_off: bool = False
    sound_mute_original: bool = False            # video drops: play the track instead of the clip's own audio
    sound_start: float = 0                       # seconds into the track it starts from
    sound_volume: float = 1                      # 0–1 against the drop's own audio
    images_auto: Optional[float] = None          # photo posts: seconds per photo when they play on their own
    promo_kind: Optional[str] = None             # "pin" | "boost"
    promo_hours: Optional[int] = None

    # Location, most to least specific. Country and county come from fixed lists; the rest is free text.
    location_country:    Optional[str] = None   # e.g. "Kenya"
    location_county:     Optional[str] = None   # e.g. "Nairobi" (or state/region for non-Kenya)
    location_sub_county: Optional[str] = None   # e.g. "Westlands"
    location_estate:     Optional[str] = None   # e.g. "Kilimani"
    poll:       Optional[DropPollInput] = None   # optional attached poll
    font_style: Optional[str] = None             # one of FONT_STYLES
    # Admin-only search keywords: lets Anonixx content (polls, photos, voice
    # notes) be found from the search bar even when it has little or no text.
    tags: Optional[List[str]] = None
    display_name: Optional[str] = None
    # Ignored: moods are worked out from the words (search_lexicon.detect_topics). Kept so old apps still post.
    topics: Optional[List[str]] = None
    # Optional feed category for a confession: one of CONFESSION_CATEGORIES. Ignored on hookups.
    category: Optional[str] = None


class PublishDropRequest(BaseModel):
    # Double-consent publish flow — the frontend always sends confirmed=True
    # on the final tap of DropsPublishScreen step 2.
    confirmed: bool = True


class ReportDropRequest(BaseModel):
    reason: str                          # short enum-ish reason
    note: Optional[str] = None           # optional free-text detail


# ==================== SPEC CONSTANTS ====================

# Drop themes (match DROP_THEMES in DropCardRenderer.jsx). Sharing to socials is the poster's choice.
VALID_THEMES = {"desire"}

# Mood tags: see VALID_MOOD_TAGS in the FEED section (the one set compose,
# search and affinity all use).

VALID_INTENSITIES = {"soft", "heavy", "devastating"}

# Card-text font presets — style composition on the two font families the app
# already ships (PlayfairDisplay / DMSans), not new font assets.
FONT_STYLES = {"classic", "sultry-script", "bold-tease", "clean", "elegant"}
# Before this, compose saved "bold-tease" on every drop without asking, so only drops from
# then on show their font_style; older ones keep the default look.
FONT_PICKER_SINCE = datetime(2026, 10, 29, tzinfo=timezone.utc)

# Section 8 — six text reactions. Anything else is rejected.
VALID_REACTIONS = {
    "That hit me.",
    "I think I know who this is.",
    "This feels like you.",
    "I'm not ready to respond.",
    "Say more.",
    "I needed to read this.",
}

# Section 19 — valid report reasons.
VALID_REPORT_REASONS = {
    "abuse", "doxxing", "self-harm-concern", "spam", "explicit", "other",
}


# ==================== HELPERS ====================

def _aware(dt: datetime) -> datetime:
    # Mongo hands datetimes back naive (UTC); make them comparable with now_utc().
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _is_premium_active(user: dict) -> bool:
    """True while a premium plan is running. `is_premium` without premium_until never expires."""
    if not user.get("is_premium") and not user.get("premium_active"):
        return False
    until = user.get("premium_until")
    if not until:
        return True
    return _ensure_aware(until) > now_utc()


def _ensure_aware(dt: datetime) -> datetime:
    """Make a datetime timezone-aware (UTC) if it isn't already."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def is_premium_user_id(user_id: str, db) -> bool:
    """_is_premium_active by user id — for the perk checks below, where the
    relevant user is usually not the caller (e.g. the drop's owner)."""
    if not user_id:
        return False
    try:
        user = await db["users"].find_one(
            {"_id": ObjectId(user_id)},
            {"is_premium": 1, "premium_active": 1, "premium_until": 1},
        )
    except Exception:
        return False
    return _is_premium_active(user) if user else False


async def unlock_cost_for(user_id: str, db) -> int:
    """What this user pays to unlock — premium halves it."""
    return PREMIUM_UNLOCK_COST if await is_premium_user_id(user_id, db) else COINS_UNLOCK_COST


async def unlock_reward_for(owner_id: str, db) -> int:
    """Flat coins the owner earns per unlock (doubled for premium)."""
    return PREMIUM_UNLOCK_REWARD_COINS if await is_premium_user_id(owner_id, db) else UNLOCK_REWARD_COINS


async def grace_days_for(user_id: str, db) -> int:
    """Days a drop survives after its FIRST unlock before cleanup deletes it
    — premium gets 14 vs 7, twice the window to collect further unlocks."""
    return PREMIUM_UNLOCKED_GRACE_DAYS if await is_premium_user_id(user_id, db) else UNLOCKED_GRACE_DAYS


def is_night_mode() -> bool:
    hour = now_utc().hour
    return hour >= NIGHT_MODE_START or hour < NIGHT_MODE_END


def get_time_ago(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    diff = int((now_utc() - dt).total_seconds())
    if diff < 60:       return "just now"
    if diff < 3600:     return f"{diff // 60}m ago"
    if diff < 86400:    return f"{diff // 3600}h ago"
    if diff < 604800:   return f"{diff // 86400}d ago"
    if diff < 2592000:  return f"{diff // 604800}w ago"
    if diff < 31536000: return f"{diff // 2592000}mo ago"
    return dt.strftime("%b %Y")


# Room notification kinds -> the switch in chat_profiles.notify (chat_profile.NOTIFY_DEFAULTS).
PUSH_KIND_PREF = {"knock": "knocks", "message": "messages", "call": "calls", "session": "sessions"}


def _in_quiet_hours(prefs: dict, now: Optional[datetime] = None) -> bool:
    qs, qe = prefs.get("quiet_start"), prefs.get("quiet_end")
    if qs is None or qe is None or qs == qe:
        return False
    local = (now or datetime.now(timezone.utc)) + timedelta(minutes=prefs.get("tz_offset_min") or 0)
    h = local.hour
    return qs <= h < qe if qs < qe else (h >= qs or h < qe)


async def send_push_notification(user_id: str, title: str, body: str, db, data: Optional[dict] = None,
                                 category: Optional[str] = None, kind: Optional[str] = None,
                                 call_signal: Optional[str] = None):
    """`category` names a set of action buttons — the app registers them by id
    (e.g. "linkup_request" -> Accept), the website's sw.js reads data.actions.
    `kind` (knock | message | call | session) applies the person's Room notification
    settings: that switch, quiet hours, and hiding message text."""
    if kind in PUSH_KIND_PREF:
        try:
            from app.api.v1.chat_profile import notify_prefs_of
            prefs = notify_prefs_of(await db["chat_profiles"].find_one({"user_id": user_id}, {"notify": 1}))
            if not prefs.get(PUSH_KIND_PREF[kind], True) or _in_quiet_hours(prefs):
                return
            if kind == "message" and not prefs.get("previews", True):
                body = "New message in your Room."
        except Exception as e:
            print(f"⚠️ Push prefs check failed: {e}")
    try:
        from app.utils.notifications import send_web_push
        web_data = dict(data or {})
        if category == "linkup_request" and web_data.get("request_id"):
            web_data["actions"] = [{"action": "accept", "title": "Accept"}]
            web_data["accept_url"] = f"/inbox?accept={web_data['request_id']}"
        await send_web_push(user_id, title, body, web_data, db)
    except Exception as e:
        print(f"⚠️ Web push failed: {e}")
    try:
        doc = await db["push_tokens"].find_one({"user_id": user_id})
        if not doc:
            return
        token = doc.get("token")
        if not token or not token.startswith("ExponentPushToken"):
            return
        if call_signal and doc.get("call_ui"):
            # Silent and high priority: the app rings full screen itself, even when closed.
            payload = {"to": token, "priority": "high", "_contentAvailable": True,
                       "data": {**(data or {}), "anx_call": call_signal}}
        else:
            payload = {"to": token, "title": title, "body": body, "sound": "default",
                       **({"data": data} if data else {}), **({"categoryId": category} if category else {})}
        async with httpx.AsyncClient() as client:
            await client.post(
                "https://exp.host/--/api/v2/push/send",
                json=payload,
                headers={"Content-Type": "application/json"},
                timeout=5.0
            )
    except Exception as e:
        print(f"⚠️ Push notification failed: {e}")


async def send_call_signal(user_id: str, call_id: str, db) -> None:
    """Stops a full-screen ring on the callee's phone (answered, declined, cancelled or missed)."""
    try:
        doc = await db["push_tokens"].find_one({"user_id": user_id})
        token = (doc or {}).get("token")
        if not doc or not doc.get("call_ui") or not token or not token.startswith("ExponentPushToken"):
            return
        async with httpx.AsyncClient() as client:
            await client.post(
                "https://exp.host/--/api/v2/push/send",
                json={"to": token, "priority": "high", "_contentAvailable": True,
                      "data": {"anx_call": "ended", "call_id": call_id}},
                headers={"Content-Type": "application/json"},
                timeout=5.0,
            )
    except Exception as e:
        print(f"⚠️ Call signal failed: {e}")


# ==================== HELPERS ============================

def _media_preview_url(media_url: Optional[str], media_type: Optional[str]) -> Optional[str]:
    """Static image for og:image: the image itself, or None for videos until a card exists."""
    if not media_url:
        return None
    if media_type == "image":
        return media_url
    return None


# ==================== CREATE DROP ========================

@router.post("")
async def create_drop(
    data: CreateDropRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
    x_country: Optional[str] = Header(None, alias="X-Country"),
):
    """Create a confession card. Authenticated users only."""
    if not data.confession and not data.media_url and not data.images:
        raise HTTPException(status_code=400, detail="Provide a confession text or attach an image/video")

    if data.confession and len(data.confession.strip()) == 0:
        raise HTTPException(status_code=400, detail="Confession cannot be empty")

    if data.confession and len(data.confession) > 900:
        raise HTTPException(status_code=400, detail="Confession must be 900 characters or less")

    # Admins (official Anonixx posts) may include phone numbers, emails and socials.
    poster = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"is_admin": 1}) or {}
    contacts_ok = bool(poster.get("is_admin"))
    if not contacts_ok and contains_contact_info(data.confession):
        raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
    if violates_policy(data.confession, data.poll.question if data.poll else None,
                       *(data.poll.options if data.poll else [])):
        raise HTTPException(status_code=400, detail=MODERATION_ERROR)

    if data.media_url and data.media_type not in ("image", "video", "voice"):
        raise HTTPException(status_code=400, detail="media_type must be 'image', 'video', or 'voice'")

    video_edit_data = clean_video_edit(data.video_edit) if data.media_url and data.media_type == "video" else None

    images_data = None
    if data.images:
        cleaned_images = [u.strip() for u in data.images if u and u.strip()]
        if len(cleaned_images) < 2 or len(cleaned_images) > 9:
            raise HTTPException(status_code=400, detail="A multi-image post needs 2–9 photos.")
        images_data = cleaned_images

    location_detail, location_display = build_location(
        data.location_country, data.location_county, data.location_sub_county, data.location_estate,
    )

    font_style = (data.font_style or "classic").strip()
    if font_style not in FONT_STYLES:
        raise HTTPException(status_code=400, detail=f"font_style must be one of: {', '.join(FONT_STYLES)}")

    poll_data = None
    if data.poll:
        poll_options = [o.strip() for o in data.poll.options if o.strip()]
        if len(poll_options) < 2 or len(poll_options) > 4:
            raise HTTPException(status_code=400, detail="Poll requires 2–4 options.")
        if not data.poll.question.strip():
            raise HTTPException(status_code=400, detail="Poll question cannot be empty.")
        if not contacts_ok and (contains_contact_info(data.poll.question) or any(contains_contact_info(o) for o in poll_options)):
            raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
        poll_images = [u.strip() for u in (data.poll.images or []) if u and u.strip()]
        if poll_images:
            if len(poll_images) > 2 or not all(u.startswith("https://") for u in poll_images):
                raise HTTPException(status_code=400, detail="A picture poll takes one or two photos.")
            if len(poll_options) != 2:
                raise HTTPException(status_code=400, detail="A picture poll has two options, left and right.")
        poll_data = {
            "question": data.poll.question.strip(),
            "options": [{"text": o, "votes": 0} for o in poll_options],
            "total_votes": 0,
            **({"images": poll_images} if poll_images else {}),
        }

    if data.is_group and (not data.group_size or data.group_size < 2 or data.group_size > 10):
        raise HTTPException(status_code=400, detail="Group size must be between 2 and 10")

    # Validate target user if specified
    if data.target_user_id:
        if data.target_user_id == current_user_id:
            raise HTTPException(status_code=400, detail="You cannot send a drop to yourself")
        if not ObjectId.is_valid(data.target_user_id):
            raise HTTPException(status_code=400, detail="Invalid target user")
        target_exists = await db["users"].find_one(
            {"_id": ObjectId(data.target_user_id)}, {"_id": 1}
        )
        if not target_exists:
            raise HTTPException(status_code=404, detail="Target user not found")

    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Polls are official-only, to keep them rare in the feed.
    if data.poll and not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Polls can only be posted by Anonixx.")

    # Regular users post text-only confessions. Photos/video/voice are
    # shared only after an unlock; media content in the feed is Anonixx's.
    if (data.media_url or data.images) and not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Confessions are text only.")

    suspended_until = user.get("posting_suspended_until")
    if suspended_until:
        if suspended_until.tzinfo is None:
            suspended_until = suspended_until.replace(tzinfo=timezone.utc)
        if suspended_until > datetime.now(timezone.utc):
            raise HTTPException(
                status_code=403,
                detail=f"Posting suspended until {suspended_until.strftime('%B %d, %Y')} — a confession you posted was confirmed deceptive.",
            )

    # ── Spec upgrade field validation (sections 11, 13, 16) ─────
    theme = (data.theme or "desire").strip()
    if theme not in VALID_THEMES:
        raise HTTPException(status_code=400, detail="Unknown theme")

    mood_tag = (data.mood_tag or "longing").strip().lower()
    if mood_tag not in VALID_MOOD_TAGS:
        raise HTTPException(status_code=400, detail="Unknown mood tag")

    intensity = (data.intensity or "heavy").strip().lower()
    if intensity not in VALID_INTENSITIES:
        raise HTTPException(status_code=400, detail="intensity must be soft, heavy, or devastating")

    # One-word recognition hint (section 11)
    recognition_hint = None
    if data.recognition_hint:
        parts = data.recognition_hint.strip().split()
        if parts:
            recognition_hint = parts[0].lower()[:16]

    # Sharing to socials is the poster's choice: only when they ticked it.
    publisher_opt_in = data.publisher_opt_in is True

    # Paid drop: super admin only, and only a Stream video the pipeline has already locked.
    paywall_doc = None
    paid = check_paywall_request(data.paywall_price, data.preview_seconds)
    if paid:
        if not is_super_admin_user(user):
            raise HTTPException(status_code=403, detail="Only the super admin can post paid drops.")
        full = data.paywall or {}
        if not (data.media_type == "video" and data.stream_uid and full.get("full_uid") and full.get("full_hls")):
            raise HTTPException(status_code=400, detail="Paid drops need a video uploaded through Stream.")
        paywall_doc = {**paid, "full_uid": full["full_uid"], "full_hls": full["full_hls"], "unlocks": 0, "coins": 0}
        publisher_opt_in = False   # the socials would get the whole video

    kind = data.kind if data.kind in ("hookup", "confession") else None
    hookup_data = clean_hookup(data.hookup) if kind == "hookup" and data.hookup else None
    if kind == "hookup" and not hookup_data:
        raise HTTPException(status_code=400, detail="Fill in your age and area for a hookup confession.")
    if kind == "hookup" and not user.get("age_verified") and not user.get("is_admin"):
        # Older accounts without the 18+ tick: the age they just entered (18+) confirms it.
        await db["users"].update_one(
            {"_id": user["_id"]},
            {"$set": {"age_verified": True, "age_attested": "hookup_age"}},
        )

    night = is_night_mode()
    price = GROUP_DROP_PRICE_USD if data.is_group else DROP_PRICE_USD
    is_admin_drop = bool(user.get("is_admin"))
    admin_name = re.sub(r"\s+", " ", (data.display_name or "").strip())[:30] or ADMIN_DROP_NAME
    tags: list = []
    if is_admin_drop and data.tags:
        for t in data.tags:
            t = re.sub(r"\s+", " ", (t or "").strip().lstrip("#").lower())[:30]
            if t and t not in tags:
                tags.append(t)
        tags = tags[:10]

    # Cover frame: only for videos, and only a file in our own storage (or, for a
    # Stream clip posted without a chosen cover, Stream's own thumbnail).
    r2_prefix = (settings.R2_PUBLIC_URL or "").rstrip("/") + "/"
    stream_uid = data.stream_uid if is_admin_drop and data.media_type == "video" else None
    cover_ok = data.cover_url and data.media_type == "video" and (
        (len(r2_prefix) > 1 and data.cover_url.startswith(r2_prefix))
        or (stream_uid and re.match(r"^https://[\w.-]+\.cloudflarestream\.com/", data.cover_url))
    )
    cover_url = data.cover_url if cover_ok else None

    # Any confession can carry a track from the Sounds library (not voice drops,
    # which already have their own audio).
    sound = None
    if data.sound_id and data.media_type != "voice":
        try:
            sound_doc = await db["sounds"].find_one({"_id": ObjectId(data.sound_id), "active": True})
        except Exception:
            sound_doc = None
        if not sound_doc:
            raise HTTPException(status_code=400, detail="That sound isn't available any more. Pick another.")
        sound = sound_match.as_drop_sound(sound_doc, auto=bool(data.sound_auto),
                                          mute_original=bool(data.sound_mute_original) and data.media_type == "video",
                                          start=data.sound_start, volume=data.sound_volume)
    elif (not data.sound_off and kind in ("confession", "hookup") and not is_admin_drop
          and not data.media_url and not images_data and not poll_data):
        # Text confessions and hookups get the track that fits what they say.
        picked, _ = await sound_match.best(db, sound_text(data.confession, hookup_data), kind)
        if picked:
            sound = sound_match.as_drop_sound(picked, auto=True)

    promo_until = None
    if is_admin_drop:
        if data.promo_kind:
            if not is_super_admin_user(user):
                raise HTTPException(status_code=403, detail="Only the super admin can pin or boost.")
            if data.promo_kind not in PROMO_KINDS or data.promo_hours not in PROMO_HOURS:
                raise HTTPException(status_code=400, detail="Pick pin or boost, for 6 hours, 1, 3 or 7 days.")
            promo_until = now_utc() + timedelta(hours=data.promo_hours)

    # Place for Near: from the typed area, else the poster's profile area, else their country.
    # Posting from somewhere else is found there; the profile location doesn't change.
    if kind == "hookup" and not location_detail:
        location_detail = hookup_place(hookup_data, user, x_country)
        if location_detail:
            location_display = ", ".join(v for v in (location_detail.get("sub_county"), location_detail.get("county"), location_detail.get("country")) if v)

    drop = {
        "_id": ObjectId(),
        "sender_id": current_user_id,
        "sender_anonymous_name": admin_name if is_admin_drop else user.get("anonymous_name", "Anonymous"),
        "is_admin_drop": is_admin_drop,
        "confession": data.confession.strip() if data.confession else None,
        # Copy the first photo to media_url/media_type for single-image consumers.
        "media_url": (images_data[0] if images_data else data.media_url) or None,
        "media_type": ("image" if images_data else data.media_type) or None,
        "image_url": data.image_url or None,
        "images": images_data,
        "images_auto": round(min(10.0, max(1.5, float(data.images_auto))), 1) if images_data and is_admin_drop and data.images_auto else None,
        "is_group": data.is_group,
        "group_size": data.group_size if data.is_group else None,
        "price": price,
        # No expiry until the first unlock (see _complete_unlock).
        "expires_at": None,
        "is_active": True,
        "is_night_mode": night,
        "unlock_count": 0,
        "admirer_count": 0,
        "reactions": [],
        # a chosen video cover doubles as the share preview (and the teaser card's backdrop)
        "card_image_url": cover_url or _media_preview_url(
            images_data[0] if images_data else data.media_url,
            "image" if images_data else data.media_type,
        ),
        "target_user_id": data.target_user_id or None,
        "intent": data.intent if data.intent in VALID_INTENTS and data.intent != "the-exchange" else None,
        "kind": kind,
        "hookup": hookup_data,
        "live_until": fresh_until((hookup_data or {}).get("fresh_window"), now_utc()) if kind == "hookup" else None,
        "created_at": now_utc(),

        # ── Drop spec upgrade fields ──────────────────────────
        "theme": theme,
        "mood_tag": mood_tag,
        "intensity": intensity,
        "recognition_hint": recognition_hint,
        "publisher_opt_in": publisher_opt_in,
        "tier": 1,
        "published_at": None,            # set by POST /drops/:id/publish
        "duration_seconds": float(data.duration_seconds) if data.duration_seconds else None,
        "waveform_data": (data.waveform_data or None) if data.media_type == "voice" else None,
        "video_edit": video_edit_data,
        "cover_url": cover_url,
        "stream_uid": stream_uid,
        "media_download_url": data.media_download_url if stream_uid and not paywall_doc else None,
        "paywall": paywall_doc,
        "guest_preview": bool(data.guest_preview and is_admin_drop and data.media_type == "video"),
        "sound": sound,
        "sound_off": bool(data.sound_off) and not sound,
        "promo_kind": data.promo_kind if promo_until else None,
        "promo_until": promo_until,
        "reaction_counts": {r: 0 for r in VALID_REACTIONS},
        "report_count": 0,
        "moderation_status": "visible",   # "visible" | "flagged" | "hidden"
        # Hookups are never hidden: everyone, guests too, sees them (curiosity brings sign-ups).
        "sensitivity": "general" if kind == "hookup" else classify_sensitivity(
            data.confession, data.poll.question if data.poll else None,
            marked_mature=data.sensitivity == "mature",
        ),
        # The poster marked it 18+ (kept for media review); 18+ alone is never blurred.
        "blur": data.sensitivity == "mature" and kind != "hookup",
        # Graphic or upsetting: veiled for every viewer. Never on a hookup.
        "sensitive": data.sensitive and kind != "hookup",
        # All drops are always public in the marketplace.
        # target_user_id means "also deliver to this inbox" — not "private only".
        "is_marketplace": True,

        # Feed-as-drops upgrade
        "location":        location_display,   # joined display string, e.g. "Kilimani, Westlands, Nairobi, Kenya"
        "location_detail": location_detail,    # {country, county, sub_county, estate} — used for filtering
        # Country the local feed matches on: the picked location, else the author's. Official drops stay global.
        "feed_country": known_country((location_detail or {}).get("country")) or (None if is_admin_drop else (
            country_from_header(x_country) or known_country(user.get("location_country")) or known_country(user.get("detected_country"))
        )),
        "poll":       poll_data,
        "font_style": font_style,
        "tags":       tags or None,
        "topics":     (detect_topics(
            data.confession, data.poll.question if data.poll else None,
            " ".join(o.get("text", "") for o in (video_edit_data or {}).get("overlays", []) if isinstance(o, dict)),
        ) or None) if kind != "hookup" else None,
        "topics_auto": True,
        "category":   data.category if kind != "hookup" and data.category in CONFESSION_CATEGORIES else None,

        # ── Native social engagement (like/save/comment/view) ─
        "liked_by":     [],
        "likes_count":  0,
        "saves_count":  0,
        "thread_count": 0,
        "views_count":  0,
    }

    # Charge after validation, so a rejected drop costs nothing. Admin drops and regular
    # confessions are free; hookup drops pay.
    post_cost = 0 if is_admin_drop or kind == "confession" else DROP_POST_COST
    if post_cost and not await is_premium_user_id(current_user_id, db):
        try:
            await debit_coins(
                db=db, user_id=current_user_id, amount=DROP_POST_COST,
                reason="drop_post", description="Posted a drop",
                meta={"drop_id": str(drop["_id"])},
            )
        except ValueError as e:
            if "Insufficient" in str(e):
                raise HTTPException(
                    status_code=402,
                    detail=f"Not enough coins. Posting a drop costs {DROP_POST_COST} coins.",
                )
            raise HTTPException(status_code=404, detail="User not found.")

    hold_for_review(drop)
    await db["drops"].insert_one(drop)
    drop_id_str = str(drop["_id"])

    # ── Queue for Anonixx socials: opted in, public, visible, never link-up; 18+ only from an admin.
    if (
        publisher_opt_in
        and socials_allowed(drop)
        and not data.target_user_id
        and drop["moderation_status"] == "visible"
    ):
        job = asyncio.create_task(_queue_for_socials(db, drop, current_user_id))
        _social_jobs.add(job)
        job.add_done_callback(_social_job_done)

    # Notify target user privately — they see no sender identity
    if data.target_user_id:
        await activity.record(db, data.target_user_id, "confession_for_you",
                              title="Someone has a confession for you", drop_id=drop_id_str)
        await send_push_notification(
            data.target_user_id,
            "Someone has a confession for you 👀",
            "They said something they couldn't say out loud. Tap to see it.",
            db,
        )

    # Update confession streak
    await _update_confession_streak(current_user_id, db)

    return {
        "id": drop_id_str,
        "expires_at": None,          # nothing counting down until first unlock
        "time_left": None,
        "is_night_mode": night,
        "price": price,
        "coins_spent": post_cost,
        "message": "Your card is live. Share it anywhere. 🔥",
    }



_social_jobs: set[asyncio.Task] = set()   # held so a running job isn't garbage-collected


def _social_job_done(job: asyncio.Task) -> None:
    _social_jobs.discard(job)
    if not job.cancelled() and job.exception():
        log.error("Queueing a drop for the socials failed", exc_info=job.exception())


async def _queue_for_socials(db, drop: dict, sender_id: str) -> None:
    """Runs after the poster gets their answer: the blurred teaser card, then the socials queue."""
    drop["published_at"] = now_utc()
    await db["drops"].update_one(
        {"_id": drop["_id"]},
        {"$set": {"published_at": drop["published_at"]}},
    )

    # Blurred teaser card for socials. If it fails, publishing goes ahead without it.
    teaser_image_url = None
    try:
        from app.services.card_generator import generate_teaser_card, upload_teaser_card
        teaser_bytes = await generate_teaser_card(drop)
        teaser_image_url = await asyncio.to_thread(upload_teaser_card, teaser_bytes, str(drop["_id"]))
        if teaser_image_url:
            await db["drops"].update_one(
                {"_id": drop["_id"]},
                {"$set": {"card_image_url": teaser_image_url}},
            )
    except Exception as e:
        print(f"⚠️ Teaser card generation failed for drop {drop['_id']}: {e}")

    await db["publisher_queue"].insert_one({
        "_id":               ObjectId(),
        "drop_id":           str(drop["_id"]),
        "sender_id":         sender_id,
        "theme":             drop.get("theme"),
        "media_type":        drop.get("media_type"),
        "confession":        drop.get("social_caption") or drop.get("confession"),
        "media_url":         drop.get("media_download_url") or drop.get("media_url"),   # socials need a plain file
        "teaser_image_url":  teaser_image_url,
        "submitted_at":      drop["published_at"],
        "status":            "queued",
        "retry_count":       0,
        "adult_ok":          not socials_safe(drop),
    })


async def _update_confession_streak(user_id: str, db):
    today = now_utc().date().isoformat()
    doc = await db["confession_streaks"].find_one({"user_id": user_id})

    if not doc:
        await db["confession_streaks"].insert_one({
            "user_id": user_id,
            "streak": 1,
            "last_confession": today,
            "longest_streak": 1,
            "created_at": now_utc()
        })
        return

    last = doc.get("last_confession")
    if last == today:
        return

    yesterday = (now_utc() - timedelta(days=1)).date().isoformat()
    current = doc.get("streak", 1)
    longest = doc.get("longest_streak", 1)

    if last == yesterday:
        new_streak = current + 1
        await db["confession_streaks"].update_one(
            {"user_id": user_id},
            {"$set": {
                "streak": new_streak,
                "last_confession": today,
                "longest_streak": max(longest, new_streak)
            }}
        )
    else:
        await db["confession_streaks"].update_one(
            {"user_id": user_id},
            {"$set": {"streak": 1, "last_confession": today}}
        )


@router.post("/{drop_id}/vote")
async def vote_on_drop_poll(
    drop_id: str,
    data: DropVoteRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(drop_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid drop ID.")

    drop = await db["drops"].find_one({"_id": oid})
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found.")

    poll = drop.get("poll")
    if not poll:
        raise HTTPException(status_code=400, detail="This drop has no poll.")

    options = poll.get("options", [])
    if data.option_index < 0 or data.option_index >= len(options):
        raise HTTPException(status_code=400, detail="Invalid option.")

    existing = await db["drop_poll_votes"].find_one({"drop_id": drop_id, "user_id": current_user_id})
    if existing:
        raise HTTPException(status_code=400, detail="You've already voted on this poll.")

    voter = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"gender": 1})
    await db["drop_poll_votes"].insert_one({
        "drop_id": drop_id,
        "user_id": current_user_id,
        "option_index": data.option_index,
        "gender": (voter or {}).get("gender") if (voter or {}).get("gender") in SPLIT_GENDERS else None,
        "created_at": now_utc(),
    })

    await db["drops"].update_one(
        {"_id": oid},
        {
            "$inc": {
                f"poll.options.{data.option_index}.votes": 1,
                "poll.total_votes": 1,
            }
        }
    )

    return await _poll_state(db, oid, drop_id, data.option_index)


VOTE_UNDO_SECONDS = 10   # the apps offer Undo for 5 s; the rest covers a slow connection


@router.delete("/{drop_id}/vote", summary="Take back a poll vote within a few seconds of casting it")
async def undo_poll_vote(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(drop_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid drop ID.")

    vote = await db["drop_poll_votes"].find_one_and_delete({
        "drop_id": drop_id,
        "user_id": current_user_id,
        "created_at": {"$gte": now_utc() - timedelta(seconds=VOTE_UNDO_SECONDS)},
    })
    if not vote:
        raise HTTPException(status_code=400, detail="Your vote is locked in.")

    await db["drops"].update_one(
        {"_id": oid},
        {"$inc": {f"poll.options.{vote['option_index']}.votes": -1, "poll.total_votes": -1}},
    )
    return await _poll_state(db, oid, drop_id, None)


async def _poll_state(db, oid: ObjectId, drop_id: str, voted_option):
    drop = await db["drops"].find_one({"_id": oid}, {"poll": 1})
    poll = (drop or {}).get("poll") or {"options": [], "total_votes": 0}
    total = max(poll.get("total_votes", 0), 0)
    options_out = [
        {
            "text": o["text"],
            "votes": max(o.get("votes", 0), 0),
            "percent": round(max(o.get("votes", 0), 0) / total * 100) if total > 0 else 0,
        }
        for o in poll["options"]
    ]
    splits = await poll_splits(db, [drop_id])
    return {
        "voted_option": voted_option,
        "total_votes": total,
        "options": options_out,
        "by_gender": splits.get(drop_id, []),
    }


SPLIT_GENDERS = ("female", "male")
SPLIT_MIN_VOTES = 10


async def poll_splits(db, drop_ids: list) -> dict:
    """Per poll: the option each gender picked most, once that gender has enough votes to stay anonymous."""
    if not drop_ids:
        return {}
    rows = await db["drop_poll_votes"].aggregate([
        {"$match": {"drop_id": {"$in": drop_ids}, "gender": {"$in": list(SPLIT_GENDERS)}}},
        {"$group": {"_id": {"d": "$drop_id", "g": "$gender", "o": "$option_index"}, "n": {"$sum": 1}}},
    ]).to_list(None)
    counts: dict = {}
    for r in rows:
        counts.setdefault(r["_id"]["d"], {}).setdefault(r["_id"]["g"], {})[r["_id"]["o"]] = r["n"]
    out: dict = {}
    for did, by_g in counts.items():
        for g in SPLIT_GENDERS:
            opts = by_g.get(g) or {}
            total = sum(opts.values())
            if total < SPLIT_MIN_VOTES:
                continue
            top = max(opts, key=opts.get)
            out.setdefault(did, []).append({"gender": g, "option": top, "percent": round(opts[top] / total * 100)})
    return out


# ==================== CARD IMAGE ====================


# ==================== REACT (pre-payment) ====================


# ==================== LIKE / SAVE / THREAD / VIEW ====================

MAX_VOICE_COMMENT_SECONDS = 30


@router.post("/{drop_id}/like")
async def like_drop(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")

    liked_by = drop.get("liked_by", [])
    if current_user_id in liked_by:
        return {"message": "Already liked", "liked": True, "likes_count": drop.get("likes_count", 0)}

    # $addToSet so a repeated request never counts the same user twice.
    updated = await db["drops"].find_one_and_update(
        {"_id": ObjectId(drop_id)},
        {"$addToSet": {"liked_by": current_user_id}, "$inc": {"likes_count": 1}},
        return_document=ReturnDocument.AFTER,
    )

    await update_drop_affinity(current_user_id, drop.get("mood_tag"), "like", db)
    await taste.record(db, current_user_id, drop, "like")

    await activity.record(db, drop["sender_id"], "like", actor_id=current_user_id, drop_id=drop_id)
    if drop["sender_id"] != current_user_id:
        await send_push_notification(
            drop["sender_id"],
            "Someone felt your words ❤️",
            "A confession you shared just got a like.",
            db,
        )

    return {"message": "Drop liked", "liked": True, "likes_count": updated.get("likes_count", 0)}


@router.delete("/{drop_id}/like")
async def unlike_drop(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")

    liked_by = drop.get("liked_by", [])
    if current_user_id not in liked_by:
        return {"message": "Not liked", "liked": False, "likes_count": drop.get("likes_count", 0)}

    updated = await db["drops"].find_one_and_update(
        {"_id": ObjectId(drop_id)},
        {"$pull": {"liked_by": current_user_id}, "$inc": {"likes_count": -1}},
        return_document=ReturnDocument.AFTER,
    )

    return {"message": "Drop unliked", "liked": False, "likes_count": max(0, updated.get("likes_count", 0))}


@router.post("/{drop_id}/audiogram", summary="Share video for a voice drop (made on first ask)")
async def drop_audiogram(drop_id: str, db = Depends(get_database)):
    from app.services.audiogram import ensure_audiogram
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(status_code=404, detail="Drop not found")
    url = await ensure_audiogram(db, drop_id)
    if not url:
        raise HTTPException(status_code=409, detail="Couldn't make the video. Try again.")
    return {"url": url}


@router.post("/{drop_id}/share-file", summary="Super admin: the drop's video or photos with caption and watermark")
async def drop_share_file(drop_id: str, _: str = Depends(require_super_admin), db = Depends(get_database)):
    from app.services.share_file import ensure_share_files
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(status_code=404, detail="Drop not found")
    made = await ensure_share_files(db, drop_id, mature_ok=True)
    if not made:
        raise HTTPException(status_code=409, detail="Couldn't make the file. Try again.")
    return {"kind": made[0], "urls": made[1]}


@router.post("/{drop_id}/not-interested")
async def not_interested(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Hide this drop from the viewer's feed. Keeps the latest 1000."""
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(status_code=400, detail="Invalid drop id")
    await db["users"].update_one(
        {"_id": ObjectId(current_user_id)},
        {"$push": {"not_interested_drop_ids": {"$each": [drop_id], "$slice": -1000}}},
    )
    await taste.record_id(db, current_user_id, drop_id, "not_interested")
    return {"ok": True}


class WatchBody(BaseModel):
    ms: int                            # time the drop was on screen
    duration: Optional[float] = None   # video / voice length in seconds, when known


def _viewer_key(user_id: Optional[str], device_id: Optional[str]) -> Optional[str]:
    """Signed-in user id, else a hashed device id (same key as drop_views)."""
    return user_id or (f"device:{fingerprint_hash(device_id)}" if device_id else None)


@router.post("/{drop_id}/watch")
async def watch_drop(
    drop_id: str,
    body: WatchBody,
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    x_tz: Optional[str] = Header(None, alias="X-Tz"),
    x_country: Optional[str] = Header(None, alias="X-Country"),
    db = Depends(get_database),
):
    """How long a drop stayed on screen: a quick skip, a long look or a full watch."""
    action = taste.watch_action(max(0, body.ms), body.duration)
    viewer_key = _viewer_key(current_user_id, x_device_id)
    if action:
        await taste.record_id(db, viewer_key, drop_id, action)
    if ObjectId.is_valid(drop_id):
        try:
            await ranker.record_watch(db, ObjectId(drop_id), viewer_key, body.ms, action, body.duration)
            drop = await db["drops"].find_one(
                {"_id": ObjectId(drop_id), "sender_id": {"$ne": viewer_key}},
                {"kind": 1, "media_type": 1, "media_url": 1, "images": 1, "mood_tag": 1,
                 "category": 1, "sensitivity": 1},
            ) if viewer_key else None
            await ranker.record_daypart(db, drop, action, ranker.part_of_day(x_tz, country_from_header(x_country)))
        except Exception as e:
            log.warning("watch stats skipped: %s", e)
    return {"ok": True}


@router.post("/{drop_id}/share")
async def share_drop(
    drop_id: str,
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    db = Depends(get_database),
):
    await taste.record_id(db, _viewer_key(current_user_id, x_device_id), drop_id, "share")
    if ObjectId.is_valid(drop_id):
        await db["drops"].update_one({"_id": ObjectId(drop_id)}, {"$inc": {"shares_count": 1}})
    return {"ok": True}


SAVE_MILESTONES = {1, 5, 10, 25, 50, 100, 250, 500, 1000}


async def reward_save(db, drop: dict, saver_id: str, saves: int) -> None:
    """The poster hears their drop was saved: in Activity every time, by push only at milestones."""
    owner = drop.get("sender_id")
    if not owner or owner == saver_id or drop.get("is_admin_drop"):
        return
    did = str(drop["_id"])
    await activity.record(db, owner, "save", actor_id=saver_id, drop_id=did)
    if saves in SAVE_MILESTONES:
        body = "Someone kept your drop." if saves == 1 else f"{saves} people kept your drop."
        await send_push_notification(owner, "Saved.", body, db, data={"type": "drop_saved", "drop_id": did})


@router.post("/{drop_id}/save")
async def save_drop(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    existing = await db["saved_drops"].find_one({"drop_id": drop_id, "user_id": current_user_id})

    if existing:
        await db["saved_drops"].delete_one({"_id": existing["_id"]})
        saves = 0
        try:
            d = await db["drops"].find_one_and_update(
                {"_id": ObjectId(drop_id)}, {"$inc": {"saves_count": -1}}, return_document=ReturnDocument.AFTER,
            )
            saves = max(0, (d or {}).get("saves_count", 0))
        except Exception:
            pass
        return {"message": "Drop removed from saved", "saved": False, "saves_count": saves}

    await db["saved_drops"].insert_one({
        "_id":        ObjectId(),
        "drop_id":    drop_id,
        "user_id":    current_user_id,
        "created_at": now_utc(),
    })
    saves = 0
    try:
        drop = await db["drops"].find_one_and_update(
            {"_id": ObjectId(drop_id)}, {"$inc": {"saves_count": 1}}, return_document=ReturnDocument.AFTER,
        )
        if drop:
            saves = max(0, drop.get("saves_count", 0))
            await update_drop_affinity(current_user_id, drop.get("mood_tag"), "save", db)
            await taste.record(db, current_user_id, drop, "save")
            await reward_save(db, drop, current_user_id, saves)
    except Exception:
        pass

    return {"message": "Saved to your collection", "saved": True, "saves_count": saves}


def paywall_out(drop: dict, unlocked: bool) -> Optional[dict]:
    pw = drop.get("paywall")
    if not pw:
        return None
    return {"price": pw["price"], "preview_seconds": pw.get("preview_seconds", PREVIEW_SECONDS_DEFAULT), "unlocked": unlocked}


@router.post("/{drop_id}/unlock")
async def unlock_paid_drop(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Pays for a paid drop (once) and returns a signed link to its full video. Calling it
    again after paying, or as the poster, returns a fresh link without charging."""
    try:
        oid = ObjectId(drop_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found.")
    drop = await db["drops"].find_one({"_id": oid, "moderation_status": {"$ne": "hidden"}}, {"paywall": 1, "sender_id": 1})
    pw = (drop or {}).get("paywall")
    if not pw:
        raise HTTPException(status_code=404, detail="This drop isn't locked.")

    async def link() -> str:
        return await stream.signed_hls(pw["full_uid"], pw["full_hls"], PAID_LINK_TTL)

    if drop.get("sender_id") == current_user_id or await db["drop_purchases"].find_one({"_id": f"{current_user_id}:{drop_id}"}):
        try:
            return {"video_url": await link(), "charged": 0}
        except Exception as e:
            log.warning("paid drop %s: signing failed: %s", drop_id, e)
            raise HTTPException(status_code=502, detail="The video isn't loading right now. Try again in a moment.")

    # Claim first (the _id is unique), so two quick taps can't charge twice.
    price = int(pw["price"])
    try:
        await db["drop_purchases"].insert_one({
            "_id": f"{current_user_id}:{drop_id}", "user_id": current_user_id, "drop_id": drop_id,
            "price": price, "created_at": now_utc(),
        })
    except DuplicateKeyError:
        return {"video_url": await link(), "charged": 0}
    try:
        balance = await debit_coins(db, current_user_id, price, "paid_drop_unlock", "Unlocked a drop", {"drop_id": drop_id})
    except ValueError:
        await db["drop_purchases"].delete_one({"_id": f"{current_user_id}:{drop_id}"})
        raise HTTPException(status_code=402, detail={"code": "insufficient_coins", "price": price})
    try:
        url = await link()
    except Exception as e:
        # Paid but nothing to watch: give the coins back and undo the purchase.
        log.warning("paid drop %s: signing failed after payment, refunding: %s", drop_id, e)
        await credit_coins(db, current_user_id, price, "paid_drop_refund", "Refund: the drop didn't load", {"drop_id": drop_id})
        await db["drop_purchases"].delete_one({"_id": f"{current_user_id}:{drop_id}"})
        raise HTTPException(status_code=502, detail="The video didn't load, so your coins are back. Try again in a moment.")
    await db["drops"].update_one({"_id": oid}, {"$inc": {"paywall.unlocks": 1, "paywall.coins": price}})
    return {"video_url": url, "charged": price, "coin_balance": balance}


@router.get("/unlocked")
async def get_unlocked_drops(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Paid drops this user has unlocked, newest purchase first."""
    rows = await db["drop_purchases"].find({"user_id": current_user_id}).sort("created_at", -1).to_list(500)
    oids = [ObjectId(r["drop_id"]) for r in rows if ObjectId.is_valid(r["drop_id"])]
    by_id = {str(d["_id"]): d async for d in db["drops"].find({"_id": {"$in": oids}})}
    drops = [by_id[r["drop_id"]] for r in rows if r["drop_id"] in by_id]
    return {"drops": await batch_format_drops(drops, current_user_id, db)}


@router.get("/saved")
async def get_saved_drops(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    saved_cursor = db["saved_drops"].find({"user_id": current_user_id}).sort("created_at", -1)
    saved = []

    async for s in saved_cursor:
        try:
            drop = await db["drops"].find_one({"_id": ObjectId(s["drop_id"])})
        except Exception:
            continue
        if not drop:
            continue

        saved_at = s["created_at"]
        if saved_at.tzinfo is None:
            saved_at = saved_at.replace(tzinfo=timezone.utc)
        saved.append({
            "id":             str(drop["_id"]),
            "confession":     drop.get("confession"),
            "media_url":      drop.get("media_url"),
            "media_type":     drop.get("media_type"),
            "mood_tag":       drop.get("mood_tag"),
            "saved_at":       saved_at.isoformat(),
            "saved_days_ago": (now_utc() - saved_at).days,
        })

    return {"saved_drops": saved, "total": len(saved)}


DUPLICATE_COMMENT_WINDOW = timedelta(seconds=60)


def _same_media(parent_id, gif_url, image_url, voice_url) -> dict:
    """Matches a comment with the same parent and attachments (absent ones absent)."""
    return {k: (v if v else {"$exists": False})
            for k, v in (("parent_id", parent_id), ("gif_url", gif_url), ("image_url", image_url), ("voice_url", voice_url))}


def _comment_out(doc: dict, user: dict) -> dict:
    out = {
        "id":             str(doc["_id"]),
        "content":        doc.get("content", ""),
        "anonymous_name": user.get("anonymous_name", "Anonymous"),
        "avatar_url":     user.get("avatar_url"),
        "gender":         user.get("gender") if user.get("gender") in AUTHOR_GENDERS else None,
        "time_ago":       "just now",
        "likes_count":    doc.get("likes_count", 0),
        "liked_by_me":    False,
        "replies":        [],
    }
    for k in ("gif_url", "image_url", "voice_url", "voice_duration"):
        if doc.get(k):
            out[k] = doc[k]
    return out


async def remove_duplicate_comments(db) -> None:
    """One-off: removes copies of a comment the same person posted on the same drop within a minute
    of the first, unless the copy has likes or replies. Runs once (marked in app_migrations)."""
    from pymongo.errors import DuplicateKeyError
    try:
        await db["app_migrations"].insert_one({"_id": "dedupe_comments_v1", "at": now_utc()})
    except DuplicateKeyError:
        return
    try:
        removed = await _dedupe_comments(db)
    except Exception as exc:
        print(f"⚠️ Duplicate comment clean-up stopped: {exc}")
        await db["app_migrations"].delete_one({"_id": "dedupe_comments_v1"})   # try again on the next start
        return
    await db["app_migrations"].update_one({"_id": "dedupe_comments_v1"}, {"$set": {"removed": removed}})


async def _dedupe_comments(db) -> int:
    removed = 0
    groups = db["drop_threads"].aggregate([
        {"$group": {
            "_id": {"d": "$drop_id", "u": "$user_id", "c": "$content", "p": "$parent_id",
                    "g": "$gif_url", "i": "$image_url", "v": "$voice_url"},
            "docs": {"$push": {"id": "$_id", "at": "$created_at", "likes": "$likes_count"}}, "n": {"$sum": 1},
        }},
        {"$match": {"n": {"$gt": 1}}},
    ], allowDiskUse=True)
    async for g in groups:
        docs = sorted(g["docs"], key=lambda x: x["at"])
        kept = docs[0]
        for d in docs[1:]:
            close = d["at"] and kept["at"] and d["at"] - kept["at"] <= DUPLICATE_COMMENT_WINDOW
            if not close or (d.get("likes") or 0) > 0 or await db["drop_threads"].count_documents({"parent_id": str(d["id"])}, limit=1):
                kept = d
                continue
            await db["drop_threads"].delete_one({"_id": d["id"]})
            await db["activity"].delete_many({"comment_id": str(d["id"])})
            if ObjectId.is_valid(g["_id"]["d"] or ""):
                await db["drops"].update_one({"_id": ObjectId(g["_id"]["d"]), "thread_count": {"$gt": 0}}, {"$inc": {"thread_count": -1}})
            removed += 1
    return removed


@router.post("/{drop_id}/thread")
async def add_to_drop_thread(
    drop_id: str,
    data: dict,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    content        = data.get("content", "").strip()
    gif_url        = data.get("gif_url",   "").strip() if data.get("gif_url")   else None
    image_url      = data.get("image_url", "").strip() if data.get("image_url") else None
    voice_url      = data.get("voice_url", "").strip() if data.get("voice_url") else None
    voice_duration = data.get("voice_duration")
    parent_id      = data.get("parent_id")

    if not content and not gif_url and not image_url and not voice_url:
        raise HTTPException(status_code=400, detail="Comment must have text, a GIF, an image, or a voice note.")

    if voice_url and (voice_duration or 0) > MAX_VOICE_COMMENT_SECONDS:
        raise HTTPException(
            status_code=400,
            detail=f"Voice notes can't be longer than {MAX_VOICE_COMMENT_SECONDS} seconds.",
        )

    if contains_contact_info(content):
        raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
    if violates_policy(content):
        raise HTTPException(status_code=400, detail=MODERATION_ERROR)

    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")

    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # A double tap or a retry after a slow response sends the same comment again: hand back the first.
    same = await db["drop_threads"].find_one({
        "drop_id": drop_id, "user_id": current_user_id, "content": content,
        "created_at": {"$gte": now_utc() - DUPLICATE_COMMENT_WINDOW},
        **_same_media(parent_id, gif_url, image_url, voice_url),
    })
    if same:
        return {**_comment_out(same, user), "message": "Reply added"}

    thread_doc = {
        "drop_id":        drop_id,
        "user_id":        current_user_id,
        "content":        content,
        "anonymous_name": user.get("anonymous_name", "Anonymous"),
        "liked_by":       [],
        "likes_count":    0,
        "created_at":     now_utc(),
    }
    if gif_url:
        thread_doc["gif_url"] = gif_url
    if image_url:
        thread_doc["image_url"] = image_url
    if voice_url:
        thread_doc["voice_url"] = voice_url
        thread_doc["voice_duration"] = voice_duration
    if parent_id:
        thread_doc["parent_id"] = parent_id

    result = await db["drop_threads"].insert_one(thread_doc)
    await db["drops"].update_one({"_id": ObjectId(drop_id)}, {"$inc": {"thread_count": 1}})

    # An ad's comments live on a hidden, ownerless drop (ads.py); they teach the feed nothing.
    owner = drop.get("sender_id")
    if not drop.get("ad_id"):
        await update_drop_affinity(current_user_id, drop.get("mood_tag"), "comment", db)
        await taste.record(db, current_user_id, drop, "comment")

    comment_id = str(result.inserted_id)
    parent_author = None
    if parent_id:
        parent = await db["drop_threads"].find_one({"_id": activity.oid(parent_id)}, {"user_id": 1})
        parent_author = parent.get("user_id") if parent else None
        await activity.record(db, parent_author, "reply", actor_id=current_user_id, text=content,
                              drop_id=drop_id, comment_id=comment_id)
    if owner and owner != parent_author:
        await activity.record(db, owner, "comment", actor_id=current_user_id, text=content,
                              drop_id=drop_id, comment_id=comment_id)
    if owner and owner != current_user_id:
        await send_template_push(
            owner, "post_response", db,
            extra_data={"url": f"/drop/{drop_id}?comment={comment_id}"},
            title_override="Someone responded to a thought like yours 💬",
            body_override="A confession you shared just got a reply.",
        )

    # Notify @mentioned users (one query; self-mentions skipped).
    mentioned_usernames = set(MENTION_RE.findall(content)) if content else set()
    if mentioned_usernames:
        pattern = "|".join(re.escape(n) for n in mentioned_usernames)
        async for mentioned in db["users"].find(
            {"username": {"$regex": f"^({pattern})$", "$options": "i"}},
            {"_id": 1},
        ):
            mentioned_id = str(mentioned["_id"])
            if mentioned_id == current_user_id:
                continue
            await activity.record(db, mentioned_id, "mention", actor_id=current_user_id, text=content,
                                  drop_id=drop_id, comment_id=comment_id)
            await send_template_push(
                mentioned_id, "post_response", db,
                extra_data={"url": f"/drop/{drop_id}?comment={comment_id}"},
                title_override="Someone mentioned you 💬",
                body_override=f"{user.get('anonymous_name', 'Someone')} tagged you in a comment.",
            )

    response = {**_comment_out({**thread_doc, "_id": result.inserted_id}, user), "message": "Reply added"}

    # Push the new comment to everyone with this drop's comments open.
    broadcast = {k: v for k, v in response.items() if k != "message"}
    broadcast["user_id"] = current_user_id
    if parent_id:
        broadcast["parent_id"] = parent_id
    await emit_new_comment(drop_id, broadcast)

    return response


@router.get("/{drop_id}/thread")
async def get_drop_thread(
    drop_id: str,
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    db = Depends(get_database),
):
    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")

    thread_docs = await db["drop_threads"].find(
        {"drop_id": drop_id}
    ).sort("created_at", 1).to_list(None)

    # Look up current avatars so a changed profile pic shows on old comments too.
    author_oids = []
    for uid in {t.get("user_id") for t in thread_docs if t.get("user_id")}:
        try:
            author_oids.append(ObjectId(uid))
        except Exception:
            pass
    avatar_by_id: dict[str, Optional[str]] = {}
    gender_by_id: dict[str, Optional[str]] = {}
    if author_oids:
        async for u in db["users"].find({"_id": {"$in": author_oids}}, {"avatar_url": 1, "gender": 1}):
            avatar_by_id[str(u["_id"])] = u.get("avatar_url")
            gender_by_id[str(u["_id"])] = u.get("gender") if u.get("gender") in AUTHOR_GENDERS else None

    def fmt(t):
        d = {
            "id":             str(t["_id"]),
            "content":        t.get("content", ""),
            "anonymous_name": t.get("anonymous_name", "Anonymous"),
            "user_id":        t.get("user_id"),   # opens their profile and Room, like a post's author
            "avatar_url":     avatar_by_id.get(t.get("user_id")),
            "gender":         gender_by_id.get(t.get("user_id")),
            "created_at":     t["created_at"].isoformat(),
            "time_ago":       get_time_ago(t["created_at"]),
            "likes_count":    t.get("likes_count", 0),
            "liked_by_me":    current_user_id in t.get("liked_by", []) if current_user_id else False,
            "is_own_reply":   t.get("user_id") == current_user_id if current_user_id else False,
            "pinned":         bool(t.get("pinned")),
            "replies":        [],
        }
        if t.get("gif_url"):
            d["gif_url"] = t["gif_url"]
        if t.get("image_url"):
            d["image_url"] = t["image_url"]
        if t.get("voice_url"):
            d["voice_url"] = t["voice_url"]
            d["voice_duration"] = t.get("voice_duration")
        return d

    by_id = {str(t["_id"]): fmt(t) for t in thread_docs}
    top   = []
    for t_raw in thread_docs:
        tid = str(t_raw["_id"])
        pid = t_raw.get("parent_id")
        if pid and str(pid) in by_id:
            by_id[str(pid)]["replies"].append(by_id[tid])
        else:
            top.append(by_id[tid])

    top.sort(key=lambda x: x["created_at"], reverse=True)
    # The pinned comment always comes first.
    pinned = [c for c in top if c["pinned"]]
    if pinned:
        top = pinned + [c for c in top if not c["pinned"]]

    return {"threads": top, "thread_count": len(top)}


@router.post("/{drop_id}/thread/{comment_id}/like")
async def like_drop_comment(
    drop_id: str,
    comment_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        comment = await db["drop_threads"].find_one({"_id": ObjectId(comment_id), "drop_id": drop_id})
    except Exception:
        raise HTTPException(status_code=404, detail="Comment not found")
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")

    liked_by = comment.get("liked_by", [])
    if current_user_id in liked_by:
        return {"liked": True, "likes_count": comment.get("likes_count", 0)}

    updated = await db["drop_threads"].find_one_and_update(
        {"_id": ObjectId(comment_id)},
        {"$addToSet": {"liked_by": current_user_id}, "$inc": {"likes_count": 1}},
        return_document=ReturnDocument.AFTER,
    )
    likes_count = updated.get("likes_count", 0)
    await emit_comment_liked(drop_id, comment_id, likes_count)
    await activity.record(db, comment.get("user_id"), "comment_like", actor_id=current_user_id,
                          text=comment.get("content"), drop_id=drop_id, comment_id=comment_id)
    return {"liked": True, "likes_count": likes_count}


@router.delete("/{drop_id}/thread/{comment_id}/like")
async def unlike_drop_comment(
    drop_id: str,
    comment_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        comment = await db["drop_threads"].find_one({"_id": ObjectId(comment_id), "drop_id": drop_id})
    except Exception:
        raise HTTPException(status_code=404, detail="Comment not found")
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")

    liked_by = comment.get("liked_by", [])
    if current_user_id not in liked_by:
        return {"liked": False, "likes_count": comment.get("likes_count", 0)}

    updated = await db["drop_threads"].find_one_and_update(
        {"_id": ObjectId(comment_id)},
        {"$pull": {"liked_by": current_user_id}, "$inc": {"likes_count": -1}},
        return_document=ReturnDocument.AFTER,
    )
    likes_count = max(0, updated.get("likes_count", 0))
    await emit_comment_liked(drop_id, comment_id, likes_count)
    return {"liked": False, "likes_count": likes_count}


@router.delete("/{drop_id}/thread/{comment_id}")
async def delete_drop_comment(
    drop_id: str,
    comment_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Delete your own comment, with the replies under it."""
    if not ObjectId.is_valid(comment_id):
        raise HTTPException(status_code=404, detail="Comment not found")
    comment = await db["drop_threads"].find_one({"_id": ObjectId(comment_id), "drop_id": drop_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    if comment.get("user_id") != current_user_id:
        raise HTTPException(status_code=403, detail="You can only delete your own comments.")

    ids, frontier = [comment["_id"]], [comment_id]
    while frontier:
        children = await db["drop_threads"].find(
            {"drop_id": drop_id, "parent_id": {"$in": frontier}}, {"_id": 1},
        ).to_list(None)
        frontier = [str(c["_id"]) for c in children]
        ids += [c["_id"] for c in children]
    res = await db["drop_threads"].delete_many({"_id": {"$in": ids}})
    updated = await db["drops"].find_one_and_update(
        {"_id": ObjectId(drop_id)}, {"$inc": {"thread_count": -res.deleted_count}},
        return_document=ReturnDocument.AFTER, projection={"thread_count": 1},
    )
    count = max(0, (updated or {}).get("thread_count", 0))
    if updated and updated.get("thread_count", 0) < 0:
        await db["drops"].update_one({"_id": ObjectId(drop_id)}, {"$set": {"thread_count": 0}})
    await emit_comment_deleted(drop_id, comment_id, count)
    return {"deleted": res.deleted_count, "thread_count": count}


@router.post("/{drop_id}/thread/{comment_id}/pin")
async def pin_drop_comment(
    drop_id: str,
    comment_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Pin a top-level comment (owner only). Replaces any earlier pin."""
    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")
    if drop.get("sender_id") != current_user_id:
        raise HTTPException(status_code=403, detail="Only the drop's author can pin a comment")

    try:
        comment = await db["drop_threads"].find_one({"_id": ObjectId(comment_id), "drop_id": drop_id})
    except Exception:
        raise HTTPException(status_code=404, detail="Comment not found")
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    if comment.get("parent_id"):
        raise HTTPException(status_code=400, detail="Only top-level comments can be pinned")

    await db["drop_threads"].update_many(
        {"drop_id": drop_id, "pinned": True}, {"$set": {"pinned": False}},
    )
    await db["drop_threads"].update_one(
        {"_id": ObjectId(comment_id)}, {"$set": {"pinned": True}},
    )
    await emit_comment_pinned(drop_id, comment_id)
    return {"pinned": True, "comment_id": comment_id}


@router.delete("/{drop_id}/thread/{comment_id}/pin")
async def unpin_drop_comment(
    drop_id: str,
    comment_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")
    if drop.get("sender_id") != current_user_id:
        raise HTTPException(status_code=403, detail="Only the drop's author can unpin a comment")

    await db["drop_threads"].update_one(
        {"_id": ObjectId(comment_id), "drop_id": drop_id}, {"$set": {"pinned": False}},
    )
    await emit_comment_unpinned(drop_id, comment_id)
    return {"pinned": False, "comment_id": comment_id}


@router.post("/{drop_id}/view")
async def view_drop(
    drop_id: str,
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    db = Depends(get_database),
):
    try:
        # One view per viewer: signed-in user id, or a hashed device id for guests.
        # Guests with no device id aren't deduplicated.
        viewer_key = None
        if current_user_id:
            viewer_key = current_user_id
        elif x_device_id:
            viewer_key = f"device:{fingerprint_hash(x_device_id)}"

        drop = None
        if viewer_key:
            result = await db["drop_views"].update_one(
                {"drop_id": drop_id, "user_id": viewer_key},
                {"$set": {"drop_id": drop_id, "user_id": viewer_key, "viewed_at": now_utc()}},
                upsert=True,
            )
            if result.upserted_id is not None:
                drop = await db["drops"].find_one_and_update(
                    {"_id": ObjectId(drop_id)}, {"$inc": {"views_count": 1}},
                    return_document=ReturnDocument.AFTER,
                )
        else:
            drop = await db["drops"].find_one_and_update(
                {"_id": ObjectId(drop_id)}, {"$inc": {"views_count": 1}},
                return_document=ReturnDocument.AFTER,
            )

        # Always return the real count so the client can sync.
        if drop is None:
            drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
        return {"status": "success", "views_count": drop.get("views_count", 0) if drop else 0}
    except Exception as e:
        print(f"View tracking skipped: {e}")
    return {"status": "success"}


# ==================== FEED ====================
# Main feed. Personalised by the viewer's mood_tag affinity.

VALID_MOOD_TAGS = {"longing", "untold", "horny", "discreet"}

_drop_count_cache: dict = {"value": 0, "ts": 0.0}


async def get_behavioral_interests(user_id: str, db) -> dict:
    doc = await db["user_affinities"].find_one({"user_id": user_id})
    if doc:
        return doc.get("affinities", {})
    return {}


async def update_drop_affinity(user_id: str, mood_tag: Optional[str], action: str, db):
    weights = {"like": 3, "save": 2, "comment": 1}
    weight = weights.get(action, 1)
    if not mood_tag or mood_tag not in VALID_MOOD_TAGS:
        return
    await db["user_affinities"].update_one(
        {"user_id": user_id},
        {"$inc": {f"affinities.{mood_tag}": weight}, "$set": {"updated_at": now_utc()}},
        upsert=True,
    )


async def track_feed_streak(user_id: str, db) -> dict:
    today = now_utc().date().isoformat()
    doc = await db["user_streaks"].find_one({"user_id": user_id})

    if not doc:
        await db["user_streaks"].insert_one({
            "user_id": user_id, "streak": 1, "last_visit": today,
            "longest_streak": 1, "created_at": now_utc(),
        })
        return {"streak": 1, "is_new_day": True, "message": "Welcome to Anonixx 🌱"}

    last_visit = doc.get("last_visit")
    current_streak = doc.get("streak", 1)
    longest = doc.get("longest_streak", 1)

    if last_visit == today:
        return {"streak": current_streak, "is_new_day": False, "message": None}

    yesterday = (now_utc() - timedelta(days=1)).date().isoformat()

    if last_visit == yesterday:
        new_streak = current_streak + 1
        new_longest = max(longest, new_streak)
        streak_messages = {
            2:  "2 days in a row 🔥",
            3:  "3 days straight. You're building something.",
            7:  "One week. This space is yours now 🌟",
            14: "Two weeks of showing up 💪",
            30: "30 days. You belong here 🏆",
        }
        message = streak_messages.get(new_streak, f"{new_streak} days in a row 🔥" if new_streak % 7 == 0 else None)
        await db["user_streaks"].update_one(
            {"user_id": user_id},
            {"$set": {"streak": new_streak, "last_visit": today, "longest_streak": new_longest}},
        )
        return {"streak": new_streak, "is_new_day": True, "message": message}
    else:
        await db["user_streaks"].update_one(
            {"user_id": user_id},
            {"$set": {"streak": 1, "last_visit": today}},
        )
        return {"streak": 1, "is_new_day": True, "message": None}


# ── Seen drops ──
# drop_views holds one row per viewer per drop, its viewed_at refreshed on every view.
SEEN_CAP = 5000          # newest seen drops skipped; past this, the oldest can come round again
RECYCLE_PREFIX = "R="    # cursor once everything's been seen: R=<viewed_at of the last one served>


# ── For you: about 70% of each page matches the viewer's taste, 30% is anything else ──
# Two shuffled streams that never overlap: "taste" = drops with a favourite feature, "explore" =
# the rest. Favourites are fixed for the visit (they ride in the cursor), so paging stays clean.
FOR_YOU_PREFIX = "Y="
TASTE_SHARE = 0.7
EXPLORE_SLOTS = (2, 5, 9)   # explore positions in a page of 10; the rest are taste


def _encode_for_you(keys: list, t_cur, e_cur, t_done: bool, e_done: bool) -> str:
    raw = json.dumps({"k": keys, "t": t_cur, "e": e_cur, "td": t_done, "ed": e_done}, separators=(",", ":"))
    return FOR_YOU_PREFIX + base64.urlsafe_b64encode(raw.encode()).decode()


def _decode_for_you(cursor: str) -> dict:
    try:
        return json.loads(base64.urlsafe_b64decode(cursor[len(FOR_YOU_PREFIX):].encode()))
    except Exception:
        raise HTTPException(status_code=400, detail="Bad cursor.")


async def _mixed(db, query: dict, limit: int, cursor: Optional[str], country, viewer_taste: dict, ranked: bool,
                 day: Optional[ranker.DayContext] = None):
    """One page of the mixed feed; ranked reads OVERFETCH times as many and keeps the best."""
    if not ranked:
        return await fetch_mixed(db, query, limit, cursor, country)
    rows, nxt, more = await fetch_mixed(db, query, limit * ranker.OVERFETCH, cursor, country)
    return ranker.top(rows, limit, viewer_taste, day), nxt, more


async def _fetch_for_you(db, query: dict, limit: int, cursor: Optional[str], country, viewer_taste: dict, ranked: bool = False,
                         day: Optional[ranker.DayContext] = None):
    fresh_state = lambda keys: {"k": keys, "t": None, "e": None, "td": False, "ed": False}
    if cursor and cursor.startswith(FOR_YOU_PREFIX):
        st = _decode_for_you(cursor)
        if ranked:
            keys = taste.pick_keys(viewer_taste)
            if keys != st["k"]:   # taste moved during the visit: follow it
                st = fresh_state(keys)
    elif cursor:
        keys = taste.pick_keys(viewer_taste) if ranked else []
        if not keys:
            # a plain cursor (the visit began with no taste yet): carry on as before
            return await _mixed(db, query, limit, cursor, country, viewer_taste, ranked, day)
        st = fresh_state(keys)
    else:
        st = fresh_state(taste.pick_keys(viewer_taste))
    match = taste.keys_filter(st["k"])
    if not match:
        plain = None if cursor and cursor.startswith(FOR_YOU_PREFIX) else cursor
        return await _mixed(db, query, limit, plain, country, viewer_taste, ranked, day)

    t_query = {"$and": [query, match]}
    e_query = {"$and": [query, {"$nor": [match]}]}
    cur = {"t": st["t"], "e": st["e"]}
    done = {"t": bool(st["td"]), "e": bool(st["ed"])}
    queries = {"t": t_query, "e": e_query}

    async def pull(which: str, n: int) -> list:
        if n <= 0 or done[which]:
            return []
        rows, cur[which], more = await _mixed(db, queries[which], n, cur[which], country, viewer_taste, ranked, day)
        done[which] = not more
        return rows

    want_t = round(limit * TASTE_SHARE)
    t_rows, e_rows = await asyncio.gather(pull("t", want_t), pull("e", limit - want_t))
    short = limit - len(t_rows) - len(e_rows)
    if short > 0 and len(t_rows) < want_t:      # taste ran short: more explore
        e_rows += await pull("e", short)
        short = limit - len(t_rows) - len(e_rows)
    if short > 0:                               # explore ran short: top up with more taste
        t_rows += await pull("t", short)

    page = []
    for i in range(len(t_rows) + len(e_rows)):
        src = e_rows if (e_rows and (i in EXPLORE_SLOTS or not t_rows)) else t_rows
        page.append(src.pop(0))
    has_more = not (done["t"] and done["e"])
    nxt = _encode_for_you(st["k"], cur["t"], cur["e"], done["t"], done["e"]) if has_more else None
    return page, nxt, has_more


async def _none_list() -> list:
    return []


async def _none_value():
    return None


async def _seen_drop_ids(db, viewer_key: str) -> list:
    rows = await db["drop_views"].find(
        {"user_id": viewer_key}, {"drop_id": 1, "_id": 0},
    ).sort("viewed_at", -1).limit(SEEN_CAP).to_list(None)
    return [ObjectId(r["drop_id"]) for r in rows if ObjectId.is_valid(r.get("drop_id") or "")]


async def _recycled_page(db, viewer_key: Optional[str], base_query: dict, limit: int, cursor: str):
    """Everything's been seen: drops in the order they were last seen, oldest first."""
    if not viewer_key:
        return [], None, False
    after = None
    raw = cursor[len(RECYCLE_PREFIX):]
    if raw:
        try:
            after = datetime.fromisoformat(raw)
        except ValueError:
            raise HTTPException(status_code=400, detail="Bad cursor.")
    q = {"user_id": viewer_key}
    if after:
        q["viewed_at"] = {"$gt": after}
    batch = limit * 3
    views = await db["drop_views"].find(q, {"drop_id": 1, "viewed_at": 1}).sort("viewed_at", 1).limit(batch).to_list(None)
    if not views:
        return [], None, False
    ids = [ObjectId(v["drop_id"]) for v in views if ObjectId.is_valid(v.get("drop_id") or "")]
    found = {d["_id"]: d async for d in db["drops"].find({"$and": [base_query, {"_id": {"$in": ids}}]})}
    page, last = [], views[-1]["viewed_at"]
    for v in views:
        d = found.get(ObjectId(v["drop_id"])) if ObjectId.is_valid(v.get("drop_id") or "") else None
        if d:
            page.append(d)
        if len(page) == limit:
            last = v["viewed_at"]
            break
    more = len(views) == batch or len(page) == limit
    return page, (f"{RECYCLE_PREFIX}{last.isoformat()}" if more else None), more


def _score_drop(drop: dict, user_affinities: dict, now: datetime, viewer_taste: Optional[dict] = None) -> float:
    score = 0.0
    if viewer_taste:
        # taste can lift a drop a tier, or drop it one (skips, Not interested)
        score += max(-20.0, min(taste.score(drop, viewer_taste) * 1.5, 25.0))
    mood = drop.get("mood_tag")
    if mood:
        score += min(user_affinities.get(mood, 0) * 2, 30)

    created_at = drop.get("created_at")
    if created_at:
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        age_hours = (now - created_at).total_seconds() / 3600
        score += 25 * max(0.0, 1.0 - age_hours / 168)

    engagement = (
        drop.get("likes_count", 0)
        + drop.get("saves_count", 0) * 1.5
        + drop.get("thread_count", 0) * 2
    )
    score += min(math.log1p(engagement) * 3, 15)
    return score


def _weighted_shuffle_drops(drops: list, user_affinities: dict, viewer_taste: Optional[dict] = None) -> list:
    now = datetime.now(timezone.utc)
    scored = [(_score_drop(d, user_affinities, now, viewer_taste), d) for d in drops]
    high   = [d for s, d in scored if s >= 50]
    medium = [d for s, d in scored if 20 <= s < 50]
    low    = [d for s, d in scored if s < 20]
    random.shuffle(high)
    random.shuffle(medium)
    random.shuffle(low)
    return high + medium + low


AUTHOR_GENDERS = {"male", "female", "nonbinary"}


async def batch_format_drops(drops: list, current_user_id: Optional[str], db) -> list:
    drop_ids     = [str(d["_id"]) for d in drops]
    drop_ids_obj = [d["_id"] for d in drops]
    hookup_ids = [str(d["_id"]) for d in drops if d.get("kind") == "hookup"]
    # Sender avatars in one query. Admin drops excluded so the real account stays hidden.
    sender_oids = [
        ObjectId(sid) for sid in {
            d.get("sender_id") for d in drops
            if d.get("sender_id") and not d.get("is_admin_drop")
        } if ObjectId.is_valid(sid)
    ]

    # The page's lookups don't depend on each other, so they run together: one
    # database round trip of waiting instead of six in a row.
    async def counts(coll, pipeline):
        return {item["_id"]: item["count"] async for item in db[coll].aggregate(pipeline)}

    async def none():
        return []

    (
        thread_counts, linkup_counts, avatar_rows, saved_rows, liked_rows, vote_rows,
    ) = await asyncio.gather(
        counts("drop_threads", [
            {"$match": {"drop_id": {"$in": drop_ids}}},
            {"$group": {"_id": "$drop_id", "count": {"$sum": 1}}},
        ]),
        # "4 linked up" social proof on hookup posts: pending + accepted requests.
        counts("drop_unlock_requests", [
            {"$match": {"target_id": {"$in": hookup_ids}, "status": {"$in": ["pending", "accepting", "accepted"]}}},
            {"$group": {"_id": "$target_id", "count": {"$sum": 1}}},
        ]) if hookup_ids else asyncio.sleep(0, result={}),
        db["users"].find({"_id": {"$in": sender_oids}}, {"avatar_url": 1, "gender": 1}).to_list(None) if sender_oids else none(),
        db["saved_drops"].find({"drop_id": {"$in": drop_ids}, "user_id": current_user_id}, {"drop_id": 1}).to_list(None) if current_user_id else none(),
        db["drops"].find({"_id": {"$in": drop_ids_obj}, "liked_by": current_user_id}, {"_id": 1}).to_list(None) if current_user_id else none(),
        db["drop_poll_votes"].find({"drop_id": {"$in": drop_ids}, "user_id": current_user_id}, {"drop_id": 1, "option_index": 1}).to_list(None) if current_user_id else none(),
    )
    sender_avatars: dict[str, Optional[str]] = {str(u["_id"]): u.get("avatar_url") for u in avatar_rows}
    sender_genders: dict[str, Optional[str]] = {
        str(u["_id"]): u.get("gender") if u.get("gender") in AUTHOR_GENDERS else None for u in avatar_rows
    }
    paid_ids = [str(d["_id"]) for d in drops if d.get("paywall")]
    unlocked_set = {
        r["drop_id"] async for r in db["drop_purchases"].find(
            {"user_id": current_user_id, "drop_id": {"$in": paid_ids}}, {"drop_id": 1},
        )
    } if current_user_id and paid_ids else set()
    saved_set = {r["drop_id"] for r in saved_rows}
    liked_set = {str(r["_id"]) for r in liked_rows}
    voted_map: dict[str, int] = {v["drop_id"]: v["option_index"] for v in vote_rows}
    offer_oids = list({ObjectId(d["offer_id"]) for d in drops if d.get("offer_id") and ObjectId.is_valid(d["offer_id"])})
    offers = {
        str(o["_id"]): {"id": str(o["_id"]), "cta": o.get("cta") or "Discover more",
                        "name": o.get("advertiser_name") or ((o.get("title") or "").splitlines() or [""])[0][:60],
                        "disclosure": OFFER_DISCLOSURE}
        async for o in db["feed_ads"].find(
            {"_id": {"$in": offer_oids}, "active": True}, {"cta": 1, "advertiser_name": 1, "title": 1},
        )
    } if offer_oids else {}

    split_map = await poll_splits(db, [str(d["_id"]) for d in drops if d.get("poll") and str(d["_id"]) in voted_map])

    formatted = []
    for drop in drops:
        did = str(drop["_id"])
        raw_poll = drop.get("poll")
        poll_out = None
        if raw_poll:
            voted_option = voted_map.get(did)
            options_out = []
            total = raw_poll.get("total_votes", 0)
            for opt in raw_poll.get("options", []):
                votes = opt.get("votes", 0)
                options_out.append({
                    "text": opt["text"],
                    "votes": votes if voted_option is not None else None,
                    "percent": round(votes / total * 100) if total > 0 and voted_option is not None else None,
                })
            poll_out = {
                "question":     raw_poll["question"],
                "options":      options_out,
                "total_votes":  total,
                "voted_option": voted_option,
                "images":       raw_poll.get("images") or None,
                "by_gender":    split_map.get(did, []) if voted_option is not None else [],
            }

        confession = drop.get("confession") or ""
        created_at = drop.get("created_at")
        has_media  = bool(drop.get("media_url"))
        if (not confession and not has_media) or not created_at:
            continue
        created_at_iso = created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at)
        formatted.append({
            "id":               did,
            # Never expose the admin account behind an official drop.
            "user_id":          None if drop.get("is_admin_drop") else drop.get("sender_id"),
            "content":          confession,
            "anonymous_name":   drop.get("sender_anonymous_name"),
            "avatar_url":       sender_avatars.get(drop.get("sender_id")),
            "author_gender":    sender_genders.get(drop.get("sender_id")),
            "is_admin_drop":    drop.get("is_admin_drop", False),
            "mood_tag":         drop.get("mood_tag"),
            "font_style":       drop.get("font_style") if drop.get("created_at") and _aware(drop["created_at"]) >= FONT_PICKER_SINCE else None,
            "theme":            drop.get("theme"),
            "intent":           drop.get("intent"),
            "kind":             drop.get("kind"),
            "category":         drop_category(drop),
            "hookup":           drop.get("hookup"),
            "live_until":       _aware(drop["live_until"]).isoformat() if drop.get("live_until") else None,
            "linkup_count":     linkup_counts.get(did, 0) if drop.get("kind") == "hookup" else None,
            "sensitivity":      drop.get("sensitivity", "general"),
            "blur":             bool(drop.get("sensitive")) and drop.get("kind") != "hookup",
            "intensity":        drop.get("intensity"),
            "media_url":        drop.get("media_url"),
            "media_type":       drop.get("media_type"),
            "video_url":        drop.get("media_url") if drop.get("media_type") == "video" else None,
            "hls_url":          drop.get("hls_url") if drop.get("media_type") == "video" else None,
            # Official drop carrying an affiliate offer: shown as a labelled link with its disclosure.
            "offer":            offers.get(drop.get("offer_id") or ""),
            # Paid drop: video_url is the clear preview. The full video comes from POST /drops/{id}/unlock.
            "paywall":          paywall_out(drop, did in unlocked_set or drop.get("sender_id") == current_user_id),
            "guest_preview":    bool(drop.get("guest_preview")) and drop.get("media_type") == "video",
            "video_edit":       drop.get("video_edit") if drop.get("media_type") == "video" else None,
            "cover_url":        drop.get("cover_url"),
            "sound":            drop.get("sound"),
            "promo_kind":       drop.get("promo_kind") if drop.get("promo_until") and _aware(drop["promo_until"]) > now_utc() else None,
            "audio_url":        drop.get("media_url") if drop.get("media_type") == "voice" else None,
            "audio_envelope":   drop.get("audio_envelope") or None if drop.get("media_type") == "voice" else None,
            "audio_captions":   drop.get("audio_captions") or None if drop.get("media_type") == "voice" else None,
            "audiogram_url":    drop.get("audiogram_hd_url") if drop.get("media_type") == "voice" else None,
            "social_share":     share_file_ok(drop, mature_ok=True),
            "image_url":        drop.get("image_url"),
            # Multi-image posts: the photos in order.
            "images":           drop.get("images") or None,
            "images_auto":      drop.get("images_auto") if drop.get("images") else None,
            "card_image_url":   drop.get("card_image_url"),
            "poll":             poll_out,
            "tags":             drop.get("tags") or None,
            "topics":           drop.get("topics") or None,
            "ad_context":       drop_interests(drop) or None,
            "thread_count":     thread_counts.get(did, 0),
            "views_count":      drop.get("views_count", 0),
            "saves_count":      drop.get("saves_count", 0),
            "likes_count":      drop.get("likes_count", 0),
            "is_liked":         did in liked_set,
            "is_saved":         did in saved_set,
            "created_at":       created_at_iso,
            "time_ago":         get_time_ago(created_at),
            "is_own_post":      drop.get("sender_id") == current_user_id if current_user_id else False,
            "type":             "drop",
        })

    return formatted


STAT_FIELDS = ("likes_count", "saves_count", "thread_count", "views_count")
MAX_STAT_IDS = 20


@router.get("/stats")
async def drop_stats(ids: str = Query(..., max_length=600), db = Depends(get_database)):
    """Current counts for the drops on screen, so likes, saves, comments and views stay live."""
    oids = [ObjectId(i) for i in list(dict.fromkeys(ids.split(",")))[:MAX_STAT_IDS] if ObjectId.is_valid(i)]
    if not oids:
        return {"stats": {}}
    rows = await db["drops"].find({"_id": {"$in": oids}}, {f: 1 for f in STAT_FIELDS}).to_list(len(oids))
    return {"stats": {str(r["_id"]): {f: r.get(f) or 0 for f in STAT_FIELDS} for r in rows}}


@router.get("/feed")
async def get_drops_feed(
    session_posts: int = Query(0, ge=0),
    cursor: Optional[str] = Query(None),
    like: Optional[str] = Query(None, max_length=24),
    authorization: Optional[str] = Header(None, alias="Authorization"),
    x_content_mode: Optional[str] = Header(None, alias="X-Content-Mode"),
    user_agent: Optional[str] = Header(None, alias="User-Agent"),
    x_country: Optional[str] = Header(None, alias="X-Country"),
    x_device_id: Optional[str] = Header(None, alias="X-Device-Id"),
    x_tz: Optional[str] = Header(None, alias="X-Tz"),
    db = Depends(get_database),
):
    current_user_id = None
    if authorization:
        try:
            from jose import jwt
            token = authorization.replace("Bearer ", "")
            payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
            current_user_id = payload.get("sub")
        except Exception as e:
            print(f"⚠️ Guest token: {e}")

    SESSION_LIMIT = 100000  # effectively uncapped: the feed pages through every drop
    BATCH_SIZE = 10

    if session_posts >= SESSION_LIMIT:
        return {
            "posts": [], "message": "session_limit", "has_more": False,
            "session_posts": session_posts, "is_guest": current_user_id is None,
        }

    drops_to_load = min(BATCH_SIZE, SESSION_LIMIT - session_posts)

    streak_info = None
    user_doc = None
    user_affinities: dict = {}

    if current_user_id:
        async def _fetch_user_doc():
            return await db["users"].find_one(
                {"_id": ObjectId(current_user_id)},
                {
                    "blocked_user_ids": 1, "not_interested_drop_ids": 1,
                    "location_country": 1, "location_county": 1,
                    "location_sub_county": 1, "location_estate": 1,
                    "feed_location_scope": 1, "age_verified": 1,
                    "detected_country": 1, "local_first": 1,
                },
            )

        streak_info, user_doc, user_affinities = await asyncio.gather(
            track_feed_streak(current_user_id, db),
            _fetch_user_doc(),
            get_behavioral_interests(current_user_id, db),
        )

    blocked_ids = list(user_doc.get("blocked_user_ids", []) if user_doc else [])
    if current_user_id:
        blocked_ids += [str(u["_id"]) async for u in db["users"].find({"blocked_user_ids": current_user_id}, {"_id": 1})]

    pool_query = {"sender_id": {"$nin": blocked_ids}} if blocked_ids else {}
    skipped = [ObjectId(i) for i in (user_doc.get("not_interested_drop_ids") or [] if user_doc else []) if ObjectId.is_valid(i)]
    if skipped:
        pool_query = {**pool_query, "_id": {"$nin": skipped}}
    pool_query = apply_content_mode(pool_query, mature_allowed(x_content_mode, user_doc, user_agent), guest=not user_doc)
    pool_query = {"$and": [pool_query, discovery_fresh(now_utc()), DISCOVERY_VISIBLE]} if pool_query else {"$and": [discovery_fresh(now_utc()), DISCOVERY_VISIBLE]}

    loc_filter = build_feed_location_filter(
        {
            "country":    user_doc.get("location_country")    if user_doc else None,
            "county":     user_doc.get("location_county")     if user_doc else None,
            "sub_county": user_doc.get("location_sub_county") if user_doc else None,
            "estate":     user_doc.get("location_estate")     if user_doc else None,
        },
        user_doc.get("feed_location_scope") if user_doc else None,
    )
    if loc_filter:
        pool_query = {"$and": [pool_query, loc_filter]} if pool_query else loc_filter

    # Mixed feed: MEDIA_RUN media drops, then one text or poll drop, repeating. Each kind pages
    # separately (utils/feed_mix.py). Local first, using the viewer's country unless turned off.
    detected = country_from_header(x_country)
    if detected and user_doc and user_doc.get("detected_country") != detected:
        await db["users"].update_one({"_id": user_doc["_id"]}, {"$set": {"detected_country": detected}})
    viewer_country = (
        known_country(user_doc.get("location_country")) if user_doc else None
    ) or detected or (known_country(user_doc.get("detected_country")) if user_doc else None)
    if user_doc and user_doc.get("local_first") is False:
        viewer_country = None

    scheduled_publisher.nudge(db)
    now = now_utc()
    stream_query = {"$and": [pool_query, not_promoted(now)]} if pool_query else not_promoted(now)

    # Never the same drop twice: drops this viewer has already seen (any visit) are skipped.
    # Once every drop has been seen, the feed carries on with the ones seen longest ago.
    viewer_key = _viewer_key(current_user_id, x_device_id)
    ranked = ranker.enabled(viewer_key)
    recycling = bool(cursor and cursor.startswith(RECYCLE_PREFIX))
    seed_id = like if like and not cursor else None
    viewer_taste, seen, seed = await asyncio.gather(
        taste.load(db, viewer_key),
        _seen_drop_ids(db, viewer_key) if viewer_key and not recycling else _none_list(),
        taste.seed_drop(db, seed_id),
    )
    # Arrived on a shared drop: what follows leans towards drops like it.
    if seed_id:
        viewer_taste = taste.with_seed(viewer_taste, seed)
        seen = [*seen, ObjectId(seed_id)] if ObjectId.is_valid(seed_id) else seen
    day = await ranker.day_context(db, x_tz, viewer_country)

    async def main_page():
        if recycling:
            return await _recycled_page(db, viewer_key, stream_query, drops_to_load, cursor)
        fresh_query = {"$and": [stream_query, {"_id": {"$nin": seen}}]} if seen else stream_query
        page, next_cursor, has_more = await _fetch_for_you(
            db, fresh_query, drops_to_load, cursor, viewer_country, viewer_taste, ranked,
            day if ranked else None,
        )
        if not has_more and seen:
            if page:
                return page, RECYCLE_PREFIX, True
            return await _recycled_page(db, viewer_key, stream_query, drops_to_load, RECYCLE_PREFIX)
        return page, next_cursor, has_more

    # Page one also gets pinned/boosted drops and, for a newcomer, a few of the drops people watch
    # to the end most (as on the web); read alongside the page so they cost no extra wait.
    newcomer = not seen and not like
    (page, next_cursor, page_has_more), extras = await asyncio.gather(
        main_page(),
        first_page_extras(
            db, stream_query=stream_query, pool_query=pool_query, now=now, day=day, country=viewer_country,
            showcase=newcomer, opener=newcomer and current_user_id is None,
        ) if not cursor else _none_value(),
    )

    ordered = page if ranked and not recycling else reslot(page, _weighted_shuffle_drops(page, user_affinities, viewer_taste))
    drops = keep_rhythm(ordered, session_posts)
    if extras:
        drops = apply_first_page_extras(drops, extras)
    formatted_drops = await batch_format_drops(drops, current_user_id, db)

    final_feed = []
    # Short divider lines between drops (shown on one line).
    divider_texts = [
        "consent isn't a mood killer.",
        "'not tonight' is a full sentence.",
        "get tested. that's respect.",
        "communication is the actual foreplay.",
        "aftercare isn't extra.",
        "a great partner keeps asking.",
        "boundaries aren't walls.",
        "the orgasm gap is real. ask more.",
        "protection isn't romantic. it's smart.",
        "you can change your mind mid-anything.",
        "reading 'no' is a required skill.",
        "your worth isn't who replies first.",
        "ask and you shall be given.",
        "you won't get what you don't ask for.",
        "say it. someone wants to give it.",
        "unposted drops make no connections.",
        "clarity isn't clingy. ask again.",
    ]

    for i, drop in enumerate(formatted_drops):
        final_feed.append(drop)
        if (i + 1) % 5 == 0 and i + 1 < len(formatted_drops):
            final_feed.append({"type": "divider", "text": random.choice(divider_texts)})

    new_session_posts = session_posts + len(drops)
    has_more = page_has_more and new_session_posts < SESSION_LIMIT

    return {
        "posts":         final_feed,
        "has_more":      has_more,
        "session_posts": new_session_posts,
        "next_cursor":   next_cursor,
        "is_guest":      current_user_id is None,
        "streak":        streak_info,
    }


@router.get("/single/{drop_id}")
async def get_single_drop(
    drop_id: str,
    x_content_mode: Optional[str] = Header(None, alias="X-Content-Mode"),
    user_agent: Optional[str] = Header(None, alias="User-Agent"),
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    db = Depends(get_database),
):
    """One drop in feed shape — target of shared links (anonixx.com/drop/<id>)."""
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(status_code=404, detail="Drop not found")
    user_doc = None
    if current_user_id and ObjectId.is_valid(current_user_id):
        user_doc = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"age_verified": 1})
    drop = await db["drops"].find_one(apply_content_mode({
        "_id": ObjectId(drop_id), "is_active": True, "moderation_status": "visible",
    }, mature_allowed(x_content_mode, user_doc, user_agent), guest=not user_doc))
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")
    formatted = await batch_format_drops([drop], current_user_id, db)
    return {"post": formatted[0]}


@router.get("/search")
async def search_drops(
    q:                   Optional[str] = Query(None),
    mood_tag:            Optional[str] = Query(None),
    intent:              Optional[str] = Query(None),
    filter:              str = Query("recent"),
    location_country:    Optional[str] = Query(None),
    location_county:     Optional[str] = Query(None),
    location_sub_county: Optional[str] = Query(None),
    location_estate:     Optional[str] = Query(None),
    limit: int = Query(20, le=50, ge=1),
    skip:  int = Query(0, ge=0),
    x_content_mode: Optional[str] = Header(None, alias="X-Content-Mode"),
    current_user_id: Optional[str] = Depends(get_optional_user_id),
    db = Depends(get_database),
):
    """Full-text search across drop confessions + sender name. Case-insensitive."""
    query = (q or "").strip()
    valid_mood   = mood_tag if mood_tag in VALID_MOOD_TAGS else None
    valid_intent = intent if intent in VALID_INTENTS else None
    loc_filter = build_location_search_filter(
        location_country, location_county, location_sub_county, location_estate,
    )
    if not query and not valid_mood and not valid_intent and not loc_filter:
        return {"results": [], "total": 0, "query": query}

    base_filter: dict = {}
    if query:
        safe_query = re.escape(query)
        rx = {"$regex": safe_query, "$options": "i"}
        base_filter["$or"] = [
            {"confession":            rx},
            {"sender_anonymous_name": rx},
            {"tags":                  rx},
            {"poll.question":         rx},
            {"video_edit.overlays.text": rx},
        ]

    if valid_mood:
        base_filter["mood_tag"] = valid_mood

    if valid_intent:
        base_filter["intent"] = valid_intent

    if filter == "recent":
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        base_filter["created_at"] = {"$gte": cutoff}

    if loc_filter:
        base_filter = {"$and": [base_filter, loc_filter]} if base_filter else loc_filter

    from app.utils.discovery import viewer_context, eligible
    ctx = await viewer_context(db, current_user_id, x_content_mode)
    base_filter = {"$and": ([base_filter] if base_filter else []) + eligible(ctx, now_utc())}

    sort_key = "likes_count" if filter == "popular" else "created_at"

    total = await db["drops"].count_documents(base_filter)
    raw   = await db["drops"].find(base_filter) \
                .sort(sort_key, -1) \
                .skip(skip) \
                .limit(limit) \
                .to_list(limit)

    results = await batch_format_drops(raw, current_user_id, db)
    return {"results": results, "total": total, "query": query, "filter": filter}


# ==================== MY DROPS (dashboard) ====================

MINE_PAGE = 20


@router.get("/mine")
async def get_my_drops(
    page: int = Query(1, ge=1),
    limit: int = Query(MINE_PAGE, ge=1, le=50),
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The current user's drops, newest first, one page at a time, with totals across all of them."""
    mine = {"sender_id": current_user_id}
    totals_rows, total_knocks = await asyncio.gather(
        db["drops"].aggregate([
            {"$match": mine},
            {"$group": {"_id": None, "n": {"$sum": 1}, "views": {"$sum": "$views_count"}, "likes": {"$sum": "$likes_count"}}},
        ]).to_list(1),
        db["drop_unlock_requests"].count_documents({"owner_id": current_user_id}),
    )
    totals = totals_rows[0] if totals_rows else {"n": 0, "views": 0, "likes": 0}
    pages = max(1, -(-totals["n"] // limit))
    page = min(page, pages)

    cursor = db["drops"].find(mine).sort("created_at", -1).skip((page - 1) * limit).limit(limit)
    drops = await cursor.to_list(limit)
    ids = [str(d["_id"]) for d in drops]

    async def counts(coll, match, key):
        rows = db[coll].aggregate([{"$match": match}, {"$group": {"_id": f"${key}", "n": {"$sum": 1}}}])
        return {r["_id"]: r["n"] async for r in rows}

    comment_counts, knock_counts = await asyncio.gather(
        counts("drop_threads", {"drop_id": {"$in": ids}}, "drop_id"),
        counts("drop_unlock_requests", {"target_id": {"$in": ids}}, "target_id"),
    )
    now = now_utc()

    formatted = []
    for drop in drops:
        created_at = drop.get("created_at")
        views = drop.get("views_count", 0)
        likes = drop.get("likes_count", 0)
        did = str(drop["_id"])
        live_until = _aware(drop["live_until"]) if drop.get("live_until") else None
        promo_until = _aware(drop["promo_until"]) if drop.get("promo_until") else None
        formatted.append({
            "id":           str(drop["_id"]),
            "content":      drop.get("confession") or "",
            "media_url":    drop.get("media_url"),
            "media_type":   drop.get("media_type"),
            "images":       drop.get("images") or None,
            "views_count":  views,
            "likes_count":  likes,
            "saves_count":  drop.get("saves_count", 0),
            "created_at":   created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at),
            "edited_at":    drop["edited_at"].isoformat() if drop.get("edited_at") else None,
            "kind":         drop.get("kind"),
            "topics":       drop.get("topics") or [],
            "country":      drop_country(drop),
            "time_ago":     get_time_ago(created_at) if created_at else "",
            "comments_count": comment_counts.get(did, 0),
            "knocks_count":   knock_counts.get(did, 0),
            "live_until":     live_until.isoformat() if live_until else None,
            "is_live":        bool(live_until and live_until > now),
            "boosted_until":  promo_until.isoformat() if promo_until and promo_until > now else None,
            "under_review":   drop.get("moderation_status") == "hidden",
        })

    return {
        "boost_cost":  BOOST_COST,
        "boost_hours": BOOST_HOURS,
        "posts":        formatted,
        "page":         page,
        "pages":        pages,
        "total_posts":  totals["n"],
        "total_views":  totals["views"],
        "total_likes":  totals["likes"],
        "total_knocks": total_knocks,
    }


BOOST_COST  = 9    # coins, everyone pays (premium included)
BOOST_HOURS = 24


@router.post("/{drop_id}/boost")
async def boost_hookup(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Owner pays BOOST_COST coins to lift a live hookup post higher in the feed for
    BOOST_HOURS (stacks onto a boost that's still running)."""
    if not ObjectId.is_valid(drop_id):
        raise HTTPException(status_code=400, detail="Invalid drop ID.")
    drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found.")
    if drop.get("sender_id") != current_user_id:
        raise HTTPException(status_code=403, detail="You can only boost your own posts.")
    if drop.get("kind") != "hookup":
        raise HTTPException(status_code=400, detail="Only hookup confessions can be boosted.")
    if drop.get("moderation_status") == "hidden":
        raise HTTPException(status_code=400, detail="This post is under review.")
    now = now_utc()
    if not drop.get("live_until") or _aware(drop["live_until"]) <= now:
        raise HTTPException(status_code=400, detail="This post has ended. Add more time first.")
    current = _aware(drop["promo_until"]) if drop.get("promo_until") else None
    if current and current > now and drop.get("promo_kind") == "pin":
        raise HTTPException(status_code=400, detail="This post is already pinned.")
    try:
        balance = await debit_coins(
            db=db, user_id=current_user_id, amount=BOOST_COST,
            reason="drop_boost", description="Boosted a hookup confession", meta={"drop_id": drop_id},
        )
    except ValueError as e:
        if "Insufficient" in str(e):
            raise HTTPException(status_code=402, detail=f"Not enough coins. A boost costs {BOOST_COST} coins.")
        raise HTTPException(status_code=404, detail="User not found.")
    until = max(current or now, now) + timedelta(hours=BOOST_HOURS)
    await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {"promo_kind": "boost", "promo_until": until}})
    return {"boosted_until": until.isoformat(), "coin_balance": balance}


@router.post("/{drop_id}/extend")
async def extend_hookup(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Retired: hookup posts now run a fixed 7 days. Kept so older app builds get a clear answer."""
    try:
        oid = ObjectId(drop_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid drop ID.")
    drop = await db["drops"].find_one({"_id": oid}, {"sender_id": 1, "kind": 1, "live_until": 1, "created_at": 1, "hookup.fresh_window": 1})
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found.")
    if drop["sender_id"] != current_user_id:
        raise HTTPException(status_code=403, detail="Only the person who posted it can extend it.")
    if drop.get("kind") != "hookup":
        raise HTTPException(status_code=400, detail="Only hookup posts run on a timer.")
    raise HTTPException(status_code=400, detail="Hookup confessions stay up 7 days, then delete themselves. Post a fresh one after.")
    now = now_utc()
    _, step, most = FRESH_WINDOWS.get((drop.get("hookup") or {}).get("fresh_window") or "tonight", FRESH_WINDOWS["tonight"])
    ceiling = _aware(drop["created_at"]) + most
    base = max(now, _aware(drop["live_until"])) if drop.get("live_until") else now
    if base >= ceiling - timedelta(minutes=1):
        limit = f"{int(most.total_seconds() // 3600)} hours" if most < timedelta(days=3) else f"{most.days} days"
        raise HTTPException(status_code=400, detail=f"This post can stay up {limit} at most. Post a fresh one.")
    live_until = min(base + step, ceiling)
    await db["drops"].update_one({"_id": oid}, {"$set": {"live_until": live_until}})
    return {"live_until": live_until.isoformat()}


class EditDropRequest(BaseModel):
    content: Optional[str] = None
    topics: Optional[List[str]] = None   # ignored; moods come from the words
    location_country: Optional[str] = None   # "" clears; country only


def drop_country(drop: dict) -> Optional[str]:
    return (drop.get("location_detail") or {}).get("country") or None


async def country_changes(db, drop: dict, country: str) -> dict:
    """$set for a new target country on a drop (country only; finer parts are dropped).
    Empty clears it: official drops go global, users' fall back to their own country."""
    raw = (country or "").strip()
    c = known_country(raw) or raw[:60] or None
    if c == drop_country(drop):
        return {}
    detail, display = build_location(c, None, None, None)
    feed = known_country(c)
    if not feed and not drop.get("is_admin_drop"):
        try:
            u = await db["users"].find_one({"_id": ObjectId(drop["sender_id"])}, {"location_country": 1, "detected_country": 1}) or {}
        except Exception:
            u = {}
        feed = known_country(u.get("location_country")) or known_country(u.get("detected_country"))
    return {"location": display, "location_detail": detail, "feed_country": feed}


@router.patch("/{drop_id}")
async def edit_drop(
    drop_id: str,
    data: EditDropRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    if data.content is None and data.location_country is None:
        raise HTTPException(status_code=400, detail="Nothing to change.")
    if data.content is not None and not data.content.strip():
        raise HTTPException(status_code=400, detail="Content cannot be empty.")

    try:
        oid = ObjectId(drop_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid drop ID.")

    drop = await db["drops"].find_one({"_id": oid})
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found.")
    if drop["sender_id"] != current_user_id:
        raise HTTPException(status_code=403, detail="You can only edit your own drops.")

    update: dict = {"edited_at": now_utc()}
    if data.content is not None:
        # Edits pass the same gates as a new post (they used to skip them, so a
        # clean post could be edited into one carrying a phone number).
        text = data.content.strip()
        if len(text) > 900:
            raise HTTPException(status_code=400, detail="Confession must be 900 characters or less")
        if not drop.get("is_admin_drop") and contains_contact_info(text):
            raise HTTPException(status_code=400, detail=CONTACT_INFO_ERROR)
        if violates_policy(text):
            raise HTTPException(status_code=400, detail=MODERATION_ERROR)
        update["confession"] = text
        update["sensitivity"] = "mature" if held(drop) else "general" if drop.get("kind") == "hookup" else classify_sensitivity(
            text, marked_mature=drop.get("sensitivity") == "mature")
        if drop.get("kind") != "hookup":
            update["topics"] = detect_topics(text) or None
    if data.location_country is not None:
        if drop.get("kind") == "hookup":
            raise HTTPException(status_code=400, detail="A hookup's place comes from its area.")
        update.update(await country_changes(db, drop, data.location_country))
    await db["drops"].update_one({"_id": oid}, {"$set": update})
    return {"message": "Drop updated.", "topics": update.get("topics", drop.get("topics")) or []}


@router.delete("/{drop_id}")
async def delete_drop(
    drop_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    try:
        oid = ObjectId(drop_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid drop ID.")

    drop = await db["drops"].find_one({"_id": oid})
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found.")
    if drop["sender_id"] != current_user_id:
        raise HTTPException(status_code=403, detail="You can only delete your own drops.")

    # Cascade delete
    await db["drops"].delete_one({"_id": oid})
    await db["drop_threads"].delete_many({"drop_id": drop_id})
    await db["saved_drops"].delete_many({"drop_id": drop_id})
    await db["drop_views"].delete_many({"drop_id": drop_id})
    await stream.delete_drop_videos(drop)   # Stream bills per stored minute

    return {"message": "Gone for good."}


# ==================== UNLOCK — COINS ====================

COINS_UNLOCK_COST         = 6    # coins required to unlock a drop

# Paid drops: the feed plays a short clear preview; the full video is locked on Stream and
# its signed link is handed out by POST /drops/{id}/unlock after payment.
PAYWALL_PRICES = (20, 50, 100, 200)
PREVIEW_SECONDS_DEFAULT = 3
PREVIEW_SECONDS_RANGE = (2, 5)
PAID_LINK_TTL = 6 * 3600   # seconds a signed full-video link keeps working


def check_paywall_request(price: Optional[int], preview: Optional[int]) -> Optional[dict]:
    """Validates a paid-drop request; returns {price, preview_seconds} or None for a free drop."""
    if price is None:
        return None
    if price not in PAYWALL_PRICES:
        raise HTTPException(status_code=400, detail=f"Pick a price of {', '.join(map(str, PAYWALL_PRICES))} coins.")
    lo, hi = PREVIEW_SECONDS_RANGE
    secs = PREVIEW_SECONDS_DEFAULT if preview is None else int(preview)
    if not lo <= secs <= hi:
        raise HTTPException(status_code=400, detail=f"The clear preview runs {lo} to {hi} seconds.")
    return {"price": price, "preview_seconds": secs}

# Hookup posts are live for HOOKUP_LIVE_HOURS, extendable up to HOOKUP_MAX_LIVE_HOURS.
# After that they leave the feed and can't be linked up with.
HOOKUP_LIVE_HOURS = 12
HOOKUP_MAX_LIVE_HOURS = 48


def live_filter(now: datetime) -> dict:
    """Feed condition: drops with no live window (everything but hookups, and
    hookups posted before the window existed) or one that hasn't run out."""
    return {"$or": [{"live_until": None}, {"live_until": {"$gt": now}}]}


AGE_GATE_DETAIL = {
    "code": "age_verification_required",
    "message": "Confirm you're 18+ first. It takes a second, and it keeps everyone here an adult.",
}
ORIGIN_AUTHOR_UNLOCK_COST = 3    # discounted rate for the author of the inspiring post


# ==================== UNLOCK — M-PESA ====================


# ==================== UNLOCK — STRIPE ====================


# ==================== M-PESA CALLBACK ====================


# ==================== POLL UNLOCK STATUS ====================


# Approx. coins per dollar (3 coins / $0.99), to record a cash unlock's coin value.
CASH_TO_COIN_RATE = 3 / 0.99


async def _credit_reward(drop: dict, coin_equivalent: int, db):
    """Credit the owner their flat unlock reward."""
    reward = await unlock_reward_for(drop["sender_id"], db)
    if reward <= 0:
        return
    try:
        await credit_coins(
            db=db,
            user_id=drop["sender_id"],
            amount=reward,
            reason="drop_unlock_reward",
            description=f"+{reward} coins — someone unlocked your drop",
            meta={
                "drop_id": str(drop["_id"]),
                "unlock_cost_coins": coin_equivalent,
                "reward_coins": reward,
            },
        )
    except ValueError:
        pass  # sender account missing — don't fail the unlocker's flow over it


async def _complete_unlock(
    drop_id: str, unlocker_id: str, drop: dict, method: str, db,
    coin_equivalent: Optional[int] = None, amount_charged: Optional[float] = None,
):
    """Finish an unlock. `amount_charged` is what the unlocker actually paid."""
    if coin_equivalent is None:
        cash_price = drop.get("price", DROP_PRICE_USD)
        coin_equivalent = round(cash_price * CASH_TO_COIN_RATE)
    await _credit_reward(drop, coin_equivalent, db)

    await db["drop_unlocks"].insert_one({
        "_id": ObjectId(),
        "drop_id": drop_id,
        "unlocker_id": unlocker_id,
        "sender_id": drop["sender_id"],
        "method": method,
        "amount": amount_charged if amount_charged is not None else drop.get("price", DROP_PRICE_USD),
        "sender_anonymous_name": drop["sender_anonymous_name"],
        "created_at": now_utc()
    })
    await db["drops"].update_one(
        {"_id": ObjectId(drop_id)},
        {"$inc": {"unlock_count": 1}}
    )

    # The first unlock starts the deletion clock, once only. Regular confessions never start it.
    if drop.get("kind") != "confession":
        grace_days = await grace_days_for(drop["sender_id"], db)
        await db["drops"].update_one(
            {"_id": ObjectId(drop_id), "expires_at": None},
            {"$set": {"expires_at": now_utc() + timedelta(days=grace_days)}},
        )

    if drop.get("kind") == "person":   # no drop was unlocked, and they just accepted the knock themselves
        return

    # Notify sender
    unlock_count = drop.get("unlock_count", 0) + 1
    await send_push_notification(
        drop["sender_id"],
        "Someone unlocked your confession 🔓",
        f"{unlock_count} {'person has' if unlock_count == 1 else 'people have'} connected with you.",
        db
    )


async def _create_drop_connection(drop_id: str, drop: dict, unlocker_id: str, db) -> str:
    """Create a connection (chat) between drop sender and unlocker."""
    # Check if connection already exists
    existing_conn = await db["drop_connections"].find_one({
        "drop_id": drop_id,
        "unlocker_id": unlocker_id
    })
    if existing_conn:
        # A fresh Let In after the owner removed them reopens the same thread.
        if existing_conn.get("removed_at"):
            await db["drop_connections"].update_one(
                {"_id": existing_conn["_id"]},
                {"$set": {"removed_at": None, "removed_by": None, "removed_reason": None, "let_in_at": now_utc()}},
            )
        # Update the unlock record with connection_id
        await db["drop_unlocks"].update_many(
            {"drop_id": drop_id, "unlocker_id": unlocker_id},
            {"$set": {"connection_id": str(existing_conn["_id"])}}
        )
        return str(existing_conn["_id"])

    unlocker = await db["users"].find_one({"_id": ObjectId(unlocker_id)})
    unlocker_name = unlocker.get("anonymous_name", "Anonymous") if unlocker else "Anonymous"

    conn = {
        "_id": ObjectId(),
        "drop_id": drop_id,
        "sender_id": drop["sender_id"],
        "sender_anonymous_name": drop["sender_anonymous_name"],
        "unlocker_id": unlocker_id,
        "unlocker_anonymous_name": unlocker_name,
        "confession": drop["confession"],
        "message_count": 0,
        "created_at": now_utc(),
        "let_in_at": now_utc(),
        "last_message_at": now_utc(),
    }
    await db["drop_connections"].insert_one(conn)
    connection_id = str(conn["_id"])

    # Update unlock record
    await db["drop_unlocks"].update_one(
        {"drop_id": drop_id, "unlocker_id": unlocker_id},
        {"$set": {"connection_id": connection_id, "sender_anonymous_name": drop["sender_anonymous_name"]}}
    )

    return connection_id


# ==================== DROP CHAT ====================

async def get_unread_message_counts(db, user_id: str) -> dict:
    """Unread message count per connection for this user. New connections start unread."""
    conns = await db["drop_connections"].find({
        "$or": [{"sender_id": user_id}, {"unlocker_id": user_id}]
    }).to_list(None)
    if not conns:
        return {}

    thresholds = {}
    for c in conns:
        is_sender = c["sender_id"] == user_id
        last_read = c.get("sender_last_read_at") if is_sender else c.get("unlocker_last_read_at")
        thresholds[str(c["_id"])] = last_read or c["created_at"]

    min_cutoff = min(thresholds.values())
    unread_msgs = await db["drop_messages"].find({
        "connection_id": {"$in": list(thresholds.keys())},
        "sender_id": {"$ne": user_id},
        "created_at": {"$gt": min_cutoff},
    }).to_list(None)

    counts = {cid: 0 for cid in thresholds}
    for m in unread_msgs:
        cid = m["connection_id"]
        if m["created_at"] > thresholds[cid]:
            counts[cid] += 1
    return counts


# The owner can remove someone they let in once this long has passed (blocking is always instant).
REMOVE_AFTER = timedelta(days=3)


def removable_at_of(conn: dict) -> datetime:
    return _ensure_aware(conn.get("let_in_at") or conn["created_at"]) + REMOVE_AFTER


@router.get("/connections")
async def get_drop_connections(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    """Get all active drop chats for current user."""
    query = {
        "$or": [
            {"sender_id": current_user_id},
            {"unlocker_id": current_user_id}
        ],
        "removed_at": None,
    }
    raw_connections, unread_counts = await asyncio.gather(
        db["drop_connections"].find(query).sort("last_message_at", -1).to_list(None),
        get_unread_message_counts(db, current_user_id),
    )
    await mark_delivered(db, current_user_id, raw_connections)

    # The other person's current avatar (it can change after connecting).
    other_ids = set()
    for conn in raw_connections:
        is_sender = conn["sender_id"] == current_user_id
        other_ids.add(conn["unlocker_id"] if is_sender else conn["sender_id"])
    avatar_by_id = {}
    gender_by_id = {}
    if other_ids:
        valid_ids = [ObjectId(oid) for oid in other_ids if ObjectId.is_valid(oid)]
        async for u in db["users"].find({"_id": {"$in": valid_ids}}, {"avatar_url": 1, "gender": 1}):
            avatar_by_id[str(u["_id"])] = u.get("avatar_url")
            gender_by_id[str(u["_id"])] = u.get("gender") if u.get("gender") in AUTHOR_GENDERS else None

    from app.websockets.events import is_user_online

    # Every chat's last message at once, not one round trip per chat.
    last_msgs = await asyncio.gather(*(
        db["drop_messages"].find_one(
            {"connection_id": str(c["_id"]), "deleted_for": {"$ne": current_user_id}},
            sort=[("created_at", -1)],
        ) for c in raw_connections
    ))

    connections = []
    for conn, last_msg in zip(raw_connections, last_msgs):
        is_sender = conn["sender_id"] == current_user_id
        other_id = conn["unlocker_id"] if is_sender else conn["sender_id"]
        other_name = conn["unlocker_anonymous_name"] if is_sender else conn["sender_anonymous_name"]

        if not last_msg:
            last_preview = None
        elif last_msg.get("deleted_for_everyone"):
            last_preview = "This message was deleted"
        else:
            last_preview = _message_preview_text(last_msg.get("content", ""), last_msg.get("media_type"), bool(last_msg.get("view_once")))

        # Seen tick, only when the last message is mine.
        other_last_read_at = conn.get("unlocker_last_read_at" if is_sender else "sender_last_read_at")
        last_message_is_own = bool(last_msg and last_msg["sender_id"] == current_user_id)
        last_message_seen = bool(
            last_message_is_own and other_last_read_at
            and last_msg["created_at"] <= other_last_read_at
        )
        other_delivered_at = conn.get("unlocker_last_delivered_at" if is_sender else "sender_last_delivered_at")
        last_message_delivered = last_message_seen or bool(
            last_message_is_own and other_delivered_at and last_msg["created_at"] <= other_delivered_at
        )

        connections.append({
            "id": str(conn["_id"]),
            "drop_id": conn["drop_id"],
            "confession": conn["confession"],
            "other_user_id": other_id,
            "other_anonymous_name": other_name,
            "other_avatar_url": avatar_by_id.get(other_id),
            "other_gender": gender_by_id.get(other_id),
            "other_is_online": is_user_online(other_id),
            "is_sender": is_sender,
            # Owner side: when "Remove from Room" unlocks (blocking never waits).
            "let_in_at": _ensure_aware(conn.get("let_in_at") or conn["created_at"]).isoformat(),
            "removable_at": removable_at_of(conn).isoformat() if is_sender else None,
            "message_count": conn.get("message_count", 0),
            "unread_count": unread_counts.get(str(conn["_id"]), 0),
            "last_message": last_preview,
            "last_message_type": (last_msg or {}).get("media_type") if last_msg and not last_msg.get("deleted_for_everyone") else None,
            "last_message_deleted": bool(last_msg and last_msg.get("deleted_for_everyone")),
            "last_message_at": conn["last_message_at"].isoformat(),
            "last_message_is_own": last_message_is_own,
            "last_message_seen": last_message_seen,
            "last_message_delivered": last_message_delivered,
            **_prefs_out(conn, current_user_id),
        })

    # Pinned chats first (most recently pinned on top), then newest activity.
    connections.sort(key=lambda c: (c["pinned_at"] or "", c["last_message_at"]), reverse=True)
    connections.sort(key=lambda c: not c["pinned"])
    return {"connections": connections}


def _prefs_out(conn: dict, user_id: str) -> dict:
    prefs = _prefs_of(conn, user_id)
    pinned_at = prefs.get("pinned_at")
    muted = _muted_until(conn, user_id)
    return {
        "pinned": bool(pinned_at),
        "pinned_at": _ensure_aware(pinned_at).isoformat() if pinned_at else None,
        "archived": bool(prefs.get("archived")),
        "muted_until": muted.isoformat() if muted else None,
    }


async def mark_delivered(db, user_id: str, conns: Optional[list] = None) -> None:
    """Everything sent to this person so far has reached their device: the sender's ticks turn
    from one to two. Runs when they come online or open their chats."""
    from app.websockets.chat import emit_messages_delivered
    if conns is None:
        conns = await db["drop_connections"].find(
            {"$or": [{"sender_id": user_id}, {"unlocker_id": user_id}], "removed_at": None},
            {"sender_id": 1, "unlocker_id": 1, "last_message_at": 1, "sender_last_delivered_at": 1, "unlocker_last_delivered_at": 1},
        ).to_list(500)
    now = now_utc()
    for c in conns:
        field = "sender_last_delivered_at" if c["sender_id"] == user_id else "unlocker_last_delivered_at"
        last, prev = c.get("last_message_at"), c.get(field)
        if not last or (prev and _ensure_aware(prev) >= _ensure_aware(last)):
            continue
        await db["drop_connections"].update_one({"_id": c["_id"]}, {"$set": {field: now}})
        other = c["unlocker_id"] if c["sender_id"] == user_id else c["sender_id"]
        await emit_messages_delivered(other, str(c["_id"]), now.isoformat())


async def _avatar_of(db, user_id: str) -> tuple[Optional[str], Optional[str]]:
    """(avatar_url, gender) for a chat header."""
    if not ObjectId.is_valid(user_id or ""):
        return None, None
    u = await db["users"].find_one({"_id": ObjectId(user_id)}, {"avatar_url": 1, "gender": 1}) or {}
    return u.get("avatar_url"), (u.get("gender") if u.get("gender") in AUTHOR_GENDERS else None)


async def _my_chat(db, connection_id: str, user_id: str) -> dict:
    """A chat I'm in and still inside of, or an HTTP error."""
    if not ObjectId.is_valid(connection_id or ""):
        raise HTTPException(status_code=404, detail="Chat not found")
    conn = await db["drop_connections"].find_one({"_id": ObjectId(connection_id)})
    if not conn or user_id not in (conn["sender_id"], conn["unlocker_id"]):
        raise HTTPException(status_code=404, detail="Chat not found")
    if conn.get("removed_at"):
        raise HTTPException(status_code=403, detail="You're no longer inside this Room.")
    return conn


MAX_PINNED = 3
MUTE_FOR = {"8h": timedelta(hours=8), "1w": timedelta(weeks=1)}
MUTE_ALWAYS = datetime(9999, 1, 1, tzinfo=timezone.utc)


class ChatPrefsUpdate(BaseModel):
    pinned: Optional[bool] = None
    archived: Optional[bool] = None
    mute: Optional[str] = None        # "8h" | "1w" | "always" | "off"


@router.post("/connections/{connection_id}/prefs")
async def update_chat_prefs(
    connection_id: str,
    body: ChatPrefsUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Pin, archive or mute a chat, for me only. Up to 3 pinned; archiving unpins."""
    conn = await _my_chat(db, connection_id, current_user_id)
    key = f"chat_prefs.{current_user_id}"
    sets, unsets = {}, {}
    if body.pinned is True and not _prefs_of(conn, current_user_id).get("pinned_at"):
        pinned = await db["drop_connections"].count_documents({
            "$or": [{"sender_id": current_user_id}, {"unlocker_id": current_user_id}],
            "removed_at": None,
            f"{key}.pinned_at": {"$ne": None},
        })
        if pinned >= MAX_PINNED:
            raise HTTPException(status_code=409, detail=f"You can pin up to {MAX_PINNED} chats.")
        sets[f"{key}.pinned_at"] = now_utc()
        sets[f"{key}.archived"] = False
    elif body.pinned is False:
        unsets[f"{key}.pinned_at"] = ""
    if body.archived is not None:
        sets[f"{key}.archived"] = body.archived
        if body.archived:
            unsets[f"{key}.pinned_at"] = ""
            sets.pop(f"{key}.pinned_at", None)
    if body.mute is not None:
        if body.mute == "off":
            unsets[f"{key}.muted_until"] = ""
        elif body.mute == "always":
            sets[f"{key}.muted_until"] = MUTE_ALWAYS
        elif body.mute in MUTE_FOR:
            sets[f"{key}.muted_until"] = now_utc() + MUTE_FOR[body.mute]
        else:
            raise HTTPException(status_code=400, detail="mute must be 8h, 1w, always or off.")
    update = {}
    if sets:
        update["$set"] = sets
    if unsets:
        update["$unset"] = unsets
    if update:
        conn = await db["drop_connections"].find_one_and_update(
            {"_id": conn["_id"]}, update, return_document=ReturnDocument.AFTER)
    return _prefs_out(conn, current_user_id)


@router.post("/connections/{connection_id}/clear")
async def clear_chat(
    connection_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Clear chat: hide every message so far, for me only (the other person keeps theirs)."""
    conn = await _my_chat(db, connection_id, current_user_id)
    res = await db["drop_messages"].update_many(
        {"connection_id": str(conn["_id"])}, {"$addToSet": {"deleted_for": current_user_id}})
    return {"cleared": res.modified_count}


@router.post("/connections/{connection_id}/messages/{message_id}/star")
async def star_message(
    connection_id: str,
    message_id: str,
    data: dict,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Star or unstar a message, for me only."""
    msg, _ = await _chat_message(db, connection_id, message_id, current_user_id)
    if current_user_id in (msg.get("deleted_for") or []):
        raise HTTPException(status_code=404, detail="Message not found")
    starred = bool(data.get("starred", True))
    op = "$addToSet" if starred else "$pull"
    await db["drop_messages"].update_one({"_id": msg["_id"]}, {op: {"starred_by": current_user_id}})
    return {"starred": starred}


def _thread_item(msg: dict, viewer_id: str) -> dict:
    """A message as a row in Starred / Media lists (never view-once media)."""
    is_own = msg["sender_id"] == viewer_id
    return {
        "id": str(msg["_id"]),
        "connection_id": msg["connection_id"],
        "content": msg.get("content") or "",
        "media_url": None if msg.get("view_once") else msg.get("media_url"),
        "media_type": msg.get("media_type"),
        "duration_seconds": msg.get("duration_seconds"),
        "is_own": is_own,
        "preview": _message_preview_text(msg.get("content", ""), msg.get("media_type"), bool(msg.get("view_once"))),
        "created_at": msg["created_at"].isoformat(),
    }


@router.get("/connections/starred")
async def starred_messages(
    connection_id: Optional[str] = None,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """My starred messages, newest first, across every chat I'm still inside (or one chat)."""
    conns = await db["drop_connections"].find({
        "$or": [{"sender_id": current_user_id}, {"unlocker_id": current_user_id}], "removed_at": None,
    }).to_list(None)
    by_id = {str(c["_id"]): c for c in conns}
    ids = [connection_id] if connection_id in by_id else ([] if connection_id else list(by_id))
    items = []
    if ids:
        async for msg in db["drop_messages"].find({
            "connection_id": {"$in": ids}, "starred_by": current_user_id,
            "deleted_for": {"$ne": current_user_id}, "deleted_for_everyone": {"$ne": True},
        }).sort("created_at", -1).limit(200):
            c = by_id[msg["connection_id"]]
            is_sender = c["sender_id"] == current_user_id
            items.append({
                **_thread_item(msg, current_user_id),
                "other_anonymous_name": c["unlocker_anonymous_name"] if is_sender else c["sender_anonymous_name"],
            })
    return {"messages": items}


LINK_RE = re.compile(r"https?://\S+", re.IGNORECASE)


@router.get("/connections/{connection_id}/media")
async def chat_media(
    connection_id: str,
    kind: str = "media",
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Media, voice notes or links shared in a chat, newest first. View-once media never appears."""
    conn = await _my_chat(db, connection_id, current_user_id)
    q = {"connection_id": str(conn["_id"]), "deleted_for": {"$ne": current_user_id},
         "deleted_for_everyone": {"$ne": True}}
    if kind == "media":
        q.update({"media_type": {"$in": ["image", "video"]}, "view_once": {"$ne": True}})
    elif kind == "voice":
        q["media_type"] = "voice"
    elif kind == "links":
        q["content"] = {"$regex": "https?://", "$options": "i"}
    else:
        raise HTTPException(status_code=400, detail="kind must be media, voice or links.")
    items = []
    async for msg in db["drop_messages"].find(q).sort("created_at", -1).limit(300):
        row = _thread_item(msg, current_user_id)
        if kind == "links":
            row["links"] = LINK_RE.findall(msg.get("content") or "")[:5]
        items.append(row)
    counts = {}
    base = {"connection_id": str(conn["_id"]), "deleted_for": {"$ne": current_user_id}, "deleted_for_everyone": {"$ne": True}}
    counts["media"] = await db["drop_messages"].count_documents({**base, "media_type": {"$in": ["image", "video"]}, "view_once": {"$ne": True}})
    counts["voice"] = await db["drop_messages"].count_documents({**base, "media_type": "voice"})
    counts["links"] = await db["drop_messages"].count_documents({**base, "content": {"$regex": "https?://", "$options": "i"}})
    return {"items": items, "counts": counts}


MAX_FORWARD = 5


@router.post("/connections/{connection_id}/messages/{message_id}/forward")
async def forward_message(
    connection_id: str,
    message_id: str,
    data: dict,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Forward one of the messages I can see to up to 5 of my other chats. View-once media and
    deleted messages can't be forwarded; blocked or removed chats are skipped."""
    from app.api.v1.chat_profile import is_blocked_between
    msg, _ = await _chat_message(db, connection_id, message_id, current_user_id)
    if current_user_id in (msg.get("deleted_for") or []):
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.get("view_once"):
        raise HTTPException(status_code=400, detail="View-once photos and videos can't be forwarded.")
    targets = [t for t in dict.fromkeys(data.get("to") or []) if isinstance(t, str)]
    if not targets:
        raise HTTPException(status_code=400, detail="Pick at least one chat.")
    if len(targets) > MAX_FORWARD:
        raise HTTPException(status_code=400, detail=f"You can forward to up to {MAX_FORWARD} chats at once.")
    sent, skipped = [], []
    for cid in targets:
        try:
            conn = await _my_chat(db, cid, current_user_id)
        except HTTPException:
            skipped.append(cid)
            continue
        other = conn["unlocker_id"] if conn["sender_id"] == current_user_id else conn["sender_id"]
        if await is_blocked_between(db, current_user_id, other):
            skipped.append(cid)
            continue
        await _deliver_message(
            db, conn, current_user_id, content=msg.get("content") or "", media_url=msg.get("media_url"),
            media_type=msg.get("media_type"), duration_seconds=msg.get("duration_seconds"), forwarded=True,
        )
        sent.append(cid)
    if not sent:
        raise HTTPException(status_code=403, detail="Those chats can't receive messages right now.")
    return {"sent": sent, "skipped": skipped}


@router.get("/connections/{connection_id}/messages")
async def get_drop_messages(
    connection_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    try:
        conn = await db["drop_connections"].find_one({"_id": ObjectId(connection_id)})
    except:
        raise HTTPException(status_code=404, detail="Connection not found")

    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    if current_user_id not in [conn["sender_id"], conn["unlocker_id"]]:
        raise HTTPException(status_code=403, detail="Access denied")
    if conn.get("removed_at"):
        raise HTTPException(status_code=403, detail="You're no longer inside this Room.")

    is_sender = conn["sender_id"] == current_user_id
    other_user_id = conn["unlocker_id"] if is_sender else conn["sender_id"]
    # The other person's last read time, which decides if my messages show as seen.
    other_last_read_at = conn.get("unlocker_last_read_at" if is_sender else "sender_last_read_at")
    other_delivered_at = conn.get("unlocker_last_delivered_at" if is_sender else "sender_last_delivered_at")

    messages = []
    async for msg in db["drop_messages"].find(
        # Hide messages this viewer deleted for themselves.
        {"connection_id": connection_id, "deleted_for": {"$ne": current_user_id}}
    ).sort("created_at", 1):
        is_own = msg["sender_id"] == current_user_id
        deleted_for_everyone = bool(msg.get("deleted_for_everyone"))

        reply_payload = _reply_payload_for(msg.get("reply_to"), current_user_id)
        # View-once media stays hidden from the receiver until they open it, and after.
        hide_media = deleted_for_everyone or (msg.get("view_once") and not is_own)

        messages.append({
            "id": str(msg["_id"]),
            # A deleted-for-everyone message keeps its row (so the thread
            # doesn't jump around) but never leaks its real content again.
            "content":         "" if deleted_for_everyone else msg["content"],
            "media_url":       None if hide_media else msg.get("media_url"),
            "media_type":      None if deleted_for_everyone else msg.get("media_type"),
            "duration_seconds": None if deleted_for_everyone else msg.get("duration_seconds"),
            "view_once":       bool(msg.get("view_once")),
            "opened":          bool(msg.get("opened_at")),
            "reactions":       _reactions_out(msg, current_user_id),
            "deleted":         deleted_for_everyone,
            "starred":         current_user_id in (msg.get("starred_by") or []),
            "forwarded":       bool(msg.get("forwarded")) and not deleted_for_everyone,
            "reply_to":        reply_payload,
            "sender_id": msg["sender_id"],
            "is_own": is_own,
            # Only meaningful on my own sent messages — ticks aren't shown
            # on messages I received.
            "seen": bool(is_own and other_last_read_at and msg["created_at"] <= other_last_read_at),
            "delivered": bool(is_own and (
                (other_last_read_at and msg["created_at"] <= other_last_read_at)
                or (other_delivered_at and msg["created_at"] <= other_delivered_at)
            )),
            "time_ago": get_time_ago(msg["created_at"]),
            "created_at": msg["created_at"].isoformat(),
        })

    # Opening (and polling) the thread marks it read; the other side is told live.
    read_field = "sender_last_read_at" if is_sender else "unlocker_last_read_at"
    seen_at = now_utc()
    from app.api.v1.chat_profile import gallery_for, room_theme_of
    from app.api.v1.drop_calls import get_active_call_for_host
    from app.websockets.events import is_user_online

    # None of these depend on each other: one wait instead of five.
    # The chat_profile is always the drop's *sender*'s (reused across every unlocker).
    _, chat_profile, active_call, knock, (other_avatar, other_gender) = await asyncio.gather(
        db["drop_connections"].update_one({"_id": ObjectId(connection_id)}, {"$set": {read_field: seen_at}}),
        db["chat_profiles"].find_one({"user_id": conn["sender_id"]}),
        get_active_call_for_host(conn["sender_id"], db, viewer_id=current_user_id),
        db["drop_unlock_requests"].find_one({"connection_id": connection_id}, {"pitch": 1, "intents": 1, "responded_at": 1}),
        _avatar_of(db, other_user_id),
    )
    await emit_messages_seen(other_user_id, connection_id, seen_at.isoformat())
    # Being let in never shows a gallery the owner keeps to themself.
    room_gallery = gallery_for(chat_profile, current_user_id, conn["sender_id"], inside=True) if chat_profile else []

    # Welcome gallery and sound, once per unlocker on first open.
    welcome_gallery = []
    welcome_sound = None
    if not is_sender and chat_profile:
        shown_to = conn.get("welcome_shown_to", [])
        if current_user_id not in shown_to:
            welcome_gallery = room_gallery
            welcome_sound = chat_profile.get("welcome_sound", "soft-chime")
            await db["drop_connections"].update_one(
                {"_id": ObjectId(connection_id)},
                {"$addToSet": {"welcome_shown_to": current_user_id}},
            )

    return {
        "messages": messages,
        "connection": {
            "id": connection_id,
            "confession": conn["confession"],
            "other_anonymous_name": conn["unlocker_anonymous_name"] if is_sender else conn["sender_anonymous_name"],
            "is_sender": is_sender,
            "host_user_id": conn["sender_id"],
            "other_user_id": other_user_id,
            "other_is_online": is_user_online(other_user_id),
            "inside_since": conn["created_at"].isoformat() if conn.get("created_at") else None,
            "removable_at": removable_at_of(conn).isoformat() if is_sender else None,
            "message_count": conn.get("message_count", 0),
            "knock_pitch": (knock or {}).get("pitch"),
            "knock_intents": (knock or {}).get("intents") or [],
            "other_avatar_url": other_avatar,
            "other_gender": other_gender,
            **_prefs_out(conn, current_user_id),
        },
        "chat_profile": {
            "background_pattern": chat_profile.get("background_pattern", "midnight-solid") if chat_profile else "midnight-solid",
            "font_style":          chat_profile.get("font_style", "clean-regular") if chat_profile else "clean-regular",
            "profile_picture_url": chat_profile.get("profile_picture_url") if chat_profile else None,
            "welcome_sound":       chat_profile.get("welcome_sound", "soft-chime") if chat_profile else "soft-chime",
            # Always available, so either side can open the gallery any time.
            "gallery":             room_gallery,
            "call_mode":           chat_profile.get("call_mode", "solo") if chat_profile else "solo",
            "room_theme":          room_theme_of(chat_profile or {}),
            "welcome_message":     (chat_profile or {}).get("welcome_message"),
        },
        "welcome_gallery": welcome_gallery,
        "welcome_sound": welcome_sound,
        "active_call": active_call,
    }


def _message_preview_text(content: str, media_type: Optional[str], view_once: bool = False) -> str:
    """Short label for a message — used both for push notification bodies
    and for the quoted snippet shown when another message replies to it."""
    if view_once and media_type in ("image", "video"):
        return "🔒 View-once " + ("photo" if media_type == "image" else "video")
    if media_type == "voice":
        return "🎙 Voice note"
    if media_type == "image":
        return "📷 Photo"
    if media_type == "video":
        return "🎥 Video"
    content = content or ""
    return content[:60] + ("..." if len(content) > 60 else "")


def _reply_payload_for(reply_to: Optional[dict], viewer_id: str) -> Optional[dict]:
    """A reply quote as seen by one viewer (`is_own` depends on who's looking)."""
    if not reply_to:
        return None
    return {
        "id":         reply_to["id"],
        "preview":    reply_to["preview"],
        "media_type": reply_to.get("media_type"),
        "is_own":     reply_to["sender_id"] == viewer_id,
    }


@router.post("/connections/{connection_id}/message")
async def send_drop_message(
    connection_id: str,
    data: dict,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database)
):
    content    = (data.get("content") or "").strip()
    media_url  = data.get("media_url")
    media_type = data.get("media_type")   # "voice" | "image" | "video"
    reply_to_id = data.get("reply_to_id")
    view_once  = bool(data.get("view_once")) and media_type in ("image", "video") and bool(media_url)

    if not content and not media_url:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if violates_policy(content):
        raise HTTPException(status_code=400, detail=MODERATION_ERROR)
    if media_url and media_type not in ("voice", "image", "video"):
        raise HTTPException(status_code=400, detail="media_type must be 'voice', 'image', or 'video'")

    try:
        conn = await db["drop_connections"].find_one({"_id": ObjectId(connection_id)})
    except:
        raise HTTPException(status_code=404, detail="Connection not found")

    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    if current_user_id not in [conn["sender_id"], conn["unlocker_id"]]:
        raise HTTPException(status_code=403, detail="Access denied")
    if conn.get("removed_at"):
        raise HTTPException(status_code=403, detail="You're no longer inside this Room.")

    # Store a snapshot of the replied-to message so the quote survives deletes.
    reply_to = None
    if reply_to_id:
        try:
            replied = await db["drop_messages"].find_one({
                "_id": ObjectId(reply_to_id), "connection_id": connection_id,
            })
        except Exception:
            replied = None
        if replied:
            reply_to = {
                "id":         str(replied["_id"]),
                "sender_id":  replied["sender_id"],
                "preview":    (
                    "This message was deleted" if replied.get("deleted_for_everyone")
                    else _message_preview_text(replied.get("content", ""), replied.get("media_type"), bool(replied.get("view_once")))
                ),
                "media_type": None if replied.get("deleted_for_everyone") else replied.get("media_type"),
            }

    msg = await _deliver_message(
        db, conn, current_user_id, content=content, media_url=media_url, media_type=media_type,
        duration_seconds=data.get("duration_seconds"), reply_to=reply_to, view_once=view_once,
    )
    return _own_message_out(msg, current_user_id)


def _own_message_out(msg: dict, viewer_id: str) -> dict:
    return {
        "id": str(msg["_id"]),
        "content": msg["content"],
        "media_url": msg.get("media_url"),
        "media_type": msg.get("media_type"),
        "duration_seconds": msg.get("duration_seconds"),
        "view_once": bool(msg.get("view_once")),
        "opened": False,
        "reactions": [],
        "deleted": False,
        "starred": False,
        "forwarded": bool(msg.get("forwarded")),
        "reply_to": _reply_payload_for(msg.get("reply_to"), viewer_id),
        "is_own": True,
        "seen": False,
        "delivered": bool(msg.get("delivered")),
        "time_ago": "just now",
        "created_at": msg["created_at"].isoformat(),
    }


def _prefs_of(conn: dict, user_id: str) -> dict:
    """This person's own settings for a chat: pinned_at, archived, muted_until."""
    return ((conn.get("chat_prefs") or {}).get(user_id)) or {}


def _muted_until(conn: dict, user_id: str) -> Optional[datetime]:
    mu = _prefs_of(conn, user_id).get("muted_until")
    mu = _ensure_aware(mu) if mu else None
    return mu if mu and mu > now_utc() else None


async def _deliver_message(db, conn: dict, sender_id: str, *, content: str, media_url=None, media_type=None,
                           duration_seconds=None, reply_to=None, view_once=False, forwarded=False) -> dict:
    """Store a message in a chat, tell the other person live, and push it unless they muted the chat."""
    connection_id = str(conn["_id"])
    msg = {
        "_id": ObjectId(),
        "connection_id": connection_id,
        "sender_id": sender_id,
        "content": content,
        "media_url": media_url,
        "media_type": media_type,
        "duration_seconds": duration_seconds,
        "reply_to": reply_to,
        "view_once": view_once,
        "forwarded": forwarded,
        "created_at": now_utc(),
    }
    await db["drop_messages"].insert_one(msg)
    await db["drop_connections"].update_one(
        {"_id": conn["_id"]},
        {"$inc": {"message_count": 1}, "$set": {"last_message_at": msg["created_at"]}}
    )

    other_id = conn["unlocker_id"] if sender_id == conn["sender_id"] else conn["sender_id"]
    sender_name = conn["sender_anonymous_name"] if sender_id == conn["sender_id"] else conn["unlocker_anonymous_name"]
    from app.websockets.events import is_user_online
    if is_user_online(other_id):
        field = "unlocker_last_delivered_at" if sender_id == conn["sender_id"] else "sender_last_delivered_at"
        await db["drop_connections"].update_one({"_id": conn["_id"]}, {"$set": {field: msg["created_at"]}})
        msg["delivered"] = True

    await emit_new_message(other_id, connection_id, {
        "id":               str(msg["_id"]),
        "content":          content,
        "media_url":        None if view_once else media_url,
        "media_type":       media_type,
        "duration_seconds": duration_seconds,
        "view_once":        view_once,
        "opened":           False,
        "reactions":        [],
        "sender_id":        sender_id,
        "is_own":           False,
        "deleted":          False,
        "starred":          False,
        "forwarded":        forwarded,
        "reply_to":         _reply_payload_for(reply_to, other_id),
        "time_ago":         "just now",
        "created_at":       msg["created_at"].isoformat(),
    })

    if not _muted_until(conn, other_id):
        await send_push_notification(
            other_id,
            f"{sender_name} sent a message 💬",
            _message_preview_text(content, media_type, view_once),
            db,
            {"url": f"/chat/{connection_id}"},
            kind="message",
        )
    return msg


@router.post("/connections/{connection_id}/messages/{message_id}/delete")
async def delete_drop_message(
    connection_id: str,
    message_id: str,
    data: dict,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Delete a message. Default hides it for you only. for_everyone (sender only) replaces it
    with "This message was deleted" for both sides, live."""
    for_everyone = bool(data.get("for_everyone"))

    try:
        conn = await db["drop_connections"].find_one({"_id": ObjectId(connection_id)})
        msg  = await db["drop_messages"].find_one({
            "_id": ObjectId(message_id), "connection_id": connection_id,
        })
    except Exception:
        raise HTTPException(status_code=404, detail="Message not found")

    if not conn or not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    if current_user_id not in [conn["sender_id"], conn["unlocker_id"]]:
        raise HTTPException(status_code=403, detail="Access denied")

    if for_everyone:
        if msg["sender_id"] != current_user_id:
            raise HTTPException(status_code=403, detail="You can only delete your own messages for everyone.")
        await db["drop_messages"].update_one(
            {"_id": ObjectId(message_id)},
            {"$set": {"deleted_for_everyone": True}},
        )
        other_id = conn["unlocker_id"] if current_user_id == conn["sender_id"] else conn["sender_id"]
        await emit_message_deleted(other_id, connection_id, message_id)
    else:
        await db["drop_messages"].update_one(
            {"_id": ObjectId(message_id)},
            {"$addToSet": {"deleted_for": current_user_id}},
        )

    return {"deleted": True, "for_everyone": for_everyone}


REACTION_EMOJIS = {"🔥", "😈", "💋", "🥵", "😂", "🖤"}


def _reactions_out(msg: dict, viewer_id: str) -> list:
    """[{emoji, count, mine}] from the per-user {user_id: emoji} map."""
    counts: dict = {}
    for uid, emoji in (msg.get("reactions") or {}).items():
        row = counts.setdefault(emoji, {"emoji": emoji, "count": 0, "mine": False})
        row["count"] += 1
        row["mine"] = row["mine"] or uid == viewer_id
    return list(counts.values())


async def _chat_message(db, connection_id: str, message_id: str, user_id: str):
    try:
        conn = await db["drop_connections"].find_one({"_id": ObjectId(connection_id)})
        msg = await db["drop_messages"].find_one({"_id": ObjectId(message_id), "connection_id": connection_id})
    except Exception:
        raise HTTPException(status_code=404, detail="Message not found")
    if not conn or not msg or msg.get("deleted_for_everyone"):
        raise HTTPException(status_code=404, detail="Message not found")
    if user_id not in [conn["sender_id"], conn["unlocker_id"]]:
        raise HTTPException(status_code=403, detail="Access denied")
    if conn.get("removed_at"):
        raise HTTPException(status_code=403, detail="You're no longer inside this Room.")
    other_id = conn["unlocker_id"] if user_id == conn["sender_id"] else conn["sender_id"]
    return msg, other_id


@router.post("/connections/{connection_id}/messages/{message_id}/react")
async def react_to_message(
    connection_id: str,
    message_id: str,
    data: dict,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Set your reaction on a message; an empty or repeated emoji removes it."""
    msg, other_id = await _chat_message(db, connection_id, message_id, current_user_id)
    emoji = data.get("emoji") or ""
    if emoji and emoji not in REACTION_EMOJIS:
        raise HTTPException(status_code=400, detail="Unsupported reaction.")
    current = (msg.get("reactions") or {}).get(current_user_id)
    key = f"reactions.{current_user_id}"
    if not emoji or emoji == current:
        update = {"$unset": {key: ""}}
    else:
        update = {"$set": {key: emoji}}
    msg = await db["drop_messages"].find_one_and_update(
        {"_id": msg["_id"]}, update, return_document=True)
    await emit_chat_event(other_id, "message_reaction", {
        "connectionId": connection_id, "messageId": message_id,
        "reactions": _reactions_out(msg, other_id),
    })
    return {"reactions": _reactions_out(msg, current_user_id)}


@router.post("/connections/{connection_id}/messages/{message_id}/open")
async def open_view_once(
    connection_id: str,
    message_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The receiver opens a view-once photo or video. Works once; the sender is told."""
    msg, other_id = await _chat_message(db, connection_id, message_id, current_user_id)
    if not msg.get("view_once") or msg["sender_id"] == current_user_id:
        raise HTTPException(status_code=400, detail="Not a view-once message.")
    claimed = await db["drop_messages"].find_one_and_update(
        {"_id": msg["_id"], "opened_at": None}, {"$set": {"opened_at": now_utc()}})
    if not claimed:
        raise HTTPException(status_code=410, detail="Already opened.")
    await emit_chat_event(other_id, "message_opened", {"connectionId": connection_id, "messageId": message_id})
    return {"media_url": msg.get("media_url"), "media_type": msg.get("media_type")}


@router.post("/connections/{connection_id}/remove")
async def remove_from_room(
    connection_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The Room owner removes a visitor, from 3 days after letting them in (REMOVE_AFTER;
    blocking is the instant option). Their threads close (messages kept); they're an outsider
    again and must knock and pay to return. No refund."""
    try:
        conn = await db["drop_connections"].find_one({"_id": ObjectId(connection_id)})
    except Exception:
        conn = None
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")
    if conn["sender_id"] != current_user_id:
        raise HTTPException(status_code=403, detail="Only the Room's owner can remove someone.")

    # The rule runs on the newest Let In between them (every open thread with this visitor).
    open_conns = await db["drop_connections"].find(
        {"sender_id": current_user_id, "unlocker_id": conn["unlocker_id"], "removed_at": None},
    ).to_list(None)
    if not open_conns:
        return {"removed": True, "closed": 0}
    unlocks_at = max(removable_at_of(c) for c in open_conns)
    if now_utc() < unlocks_at:
        raise HTTPException(status_code=409, detail={
            "code": "too_soon",
            "message": "You can remove someone 3 days after letting them in. If something's wrong, block them.",
            "removable_at": unlocks_at.isoformat(),
        })

    result = await db["drop_connections"].update_many(
        {"sender_id": current_user_id, "unlocker_id": conn["unlocker_id"], "removed_at": None},
        {"$set": {"removed_at": now_utc(), "removed_by": current_user_id, "removed_reason": "removed"}},
    )
    await _end_calls_between(current_user_id, conn["unlocker_id"], db)
    return {"removed": True, "closed": result.modified_count}


async def close_connections_between(a: str, b: str, db, reason: str = "blocked") -> int:
    """Close every thread between two people at once (used by block: no 3-day wait)."""
    res = await db["drop_connections"].update_many(
        {"$or": [{"sender_id": a, "unlocker_id": b}, {"sender_id": b, "unlocker_id": a}], "removed_at": None},
        {"$set": {"removed_at": now_utc(), "removed_by": a, "removed_reason": reason}},
    )
    await _end_calls_between(a, b, db)
    return res.modified_count


async def _end_calls_between(a: str, b: str, db) -> None:
    """A removal or block also ends their direct calls and takes the visitor out of group sessions."""
    try:
        from app.api.v1.drop_calls import drop_user_from_calls
        await drop_user_from_calls(a, b, db)
    except Exception as e:
        log.warning(f"Ending calls after removal failed: {e}")


@router.get("/room/visitors")
async def list_room_visitors(
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """The owner's visitor book: everyone they've let in, current and past, newest first.
    One row per person (their newest thread)."""
    rows = {}
    async for c in db["drop_connections"].find({"sender_id": current_user_id}).sort("created_at", -1):
        uid = c["unlocker_id"]
        if uid in rows:
            continue
        rows[uid] = c
    avatars = {}
    ids = [ObjectId(u) for u in rows if ObjectId.is_valid(u)]
    if ids:
        async for u in db["users"].find({"_id": {"$in": ids}}, {"avatar_url": 1, "anonymous_name": 1, "gender": 1}):
            avatars[str(u["_id"])] = u
    me = await db["users"].find_one({"_id": ObjectId(current_user_id)}, {"blocked_user_ids": 1}) or {}
    blocked = set(me.get("blocked_user_ids", []))
    out = []
    for uid, c in rows.items():
        u = avatars.get(uid, {})
        removed = c.get("removed_at")
        out.append({
            "user_id": uid,
            "connection_id": str(c["_id"]),
            "anonymous_name": u.get("anonymous_name") or c.get("unlocker_anonymous_name") or "Anonymous",
            "avatar_url": u.get("avatar_url"),
            "gender": u.get("gender") if u.get("gender") in AUTHOR_GENDERS else None,
            "status": "blocked" if uid in blocked else ("removed" if removed else "inside"),
            "let_in_at": _ensure_aware(c.get("let_in_at") or c["created_at"]).isoformat(),
            "removable_at": None if removed else removable_at_of(c).isoformat(),
            "removed_at": _ensure_aware(removed).isoformat() if removed else None,
            "last_message_at": _ensure_aware(c["last_message_at"]).isoformat() if c.get("last_message_at") else None,
        })
    return {"visitors": out}


@router.get("/room/{host_user_id}/guests")
async def list_room_guests(
    host_user_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Everyone connected with this host. Visible to the host and their connections."""
    is_host = current_user_id == host_user_id
    if not is_host and not await db["drop_connections"].find_one(
        {"sender_id": host_user_id, "unlocker_id": current_user_id}
    ):
        raise HTTPException(status_code=403, detail="Unlock a drop from this person first.")

    from app.websockets.events import is_user_online

    guests = []
    async for conn in db["drop_connections"].find({"sender_id": host_user_id}):
        guests.append({
            "user_id": conn["unlocker_id"],
            "anonymous_name": conn.get("unlocker_anonymous_name", "Anonymous"),
            "is_online": is_user_online(conn["unlocker_id"]),
            "unlocked_at": conn["_id"].generation_time.isoformat() if hasattr(conn["_id"], "generation_time") else None,
        })

    guests.sort(key=lambda g: g["is_online"], reverse=True)
    return {"guests": guests, "is_host": is_host}


# ==================== RENEW DROP ====================


# ==================== DAILY LIMIT (removed) ====================


# ==================== PUBLISH (section 16) ====================

@router.post("/{drop_id}/publish")
async def publish_drop(
    drop_id: str,
    data: PublishDropRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Publish a drop to Anonixx's social pages (after the poster confirms twice)."""
    if not data.confirmed:
        raise HTTPException(status_code=400, detail="Explicit confirmation required")

    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")

    if drop["sender_id"] != current_user_id:
        raise HTTPException(status_code=403, detail="Only the sender can publish this drop")

    if drop.get("moderation_status") == "hidden":
        raise HTTPException(status_code=400, detail="This drop is under review and cannot be published.")

    if not socials_safe(drop):
        raise HTTPException(status_code=400, detail="Link up and 18+ drops stay on Anonixx.")

    if drop.get("published_at"):
        return {"message": "Already published", "published_at": drop["published_at"].isoformat()}

    published_at = now_utc()
    await db["drops"].update_one(
        {"_id": ObjectId(drop_id)},
        {"$set": {
            "publisher_opt_in": True,
            "published_at":     published_at,
        }},
    )

    teaser_image_url = None
    try:
        from app.services.card_generator import generate_teaser_card, upload_teaser_card
        teaser_bytes = await generate_teaser_card(drop)
        teaser_image_url = upload_teaser_card(teaser_bytes, drop_id)
        if teaser_image_url:
            await db["drops"].update_one(
                {"_id": ObjectId(drop_id)},
                {"$set": {"card_image_url": teaser_image_url}},
            )
    except Exception as e:
        print(f"⚠️ Teaser card generation failed for drop {drop_id}: {e}")

    # Queue for the social publishing worker (app/tasks/publisher_worker.py).
    await db["publisher_queue"].insert_one({
        "_id":               ObjectId(),
        "drop_id":           drop_id,
        "sender_id":         current_user_id,
        "theme":             drop.get("theme"),
        "media_type":        drop.get("media_type"),         # text | image | video | None
        "confession":        drop.get("confession"),
        "media_url":         drop.get("media_download_url") or drop.get("media_url"),   # socials need a plain file
        "teaser_image_url":  teaser_image_url,
        "submitted_at":      published_at,
        "status":            "queued",                       # queued | processing | posted | failed | rejected
        "retry_count":       0,
    })

    return {
        "message":      "Published to Anonixx social queue.",
        "published_at": published_at.isoformat(),
    }


# ==================== MODERATION / REPORT (section 19) ====================

@router.post("/{drop_id}/report")
async def report_drop(
    drop_id: str,
    data: ReportDropRequest,
    current_user_id: str = Depends(get_current_user_id),
    db = Depends(get_database),
):
    """Report a drop. One report per user; 3 reports flag it. Self-harm reports hide it at once
    and show the reporter support resources."""
    reason = (data.reason or "").strip().lower()
    if reason not in VALID_REPORT_REASONS:
        raise HTTPException(
            status_code=400,
            detail=f"reason must be one of: {', '.join(sorted(VALID_REPORT_REASONS))}",
        )

    try:
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Drop not found")
    if not drop:
        raise HTTPException(status_code=404, detail="Drop not found")

    # Idempotent: one report per user per drop.
    existing = await db["drop_reports"].find_one({
        "drop_id":     drop_id,
        "reporter_id": current_user_id,
    })
    if existing:
        return {"message": "Report already received. Thank you."}

    note = (data.note or "").strip()[:500] or None

    await db["drop_reports"].insert_one({
        "_id":         ObjectId(),
        "drop_id":     drop_id,
        "reporter_id": current_user_id,
        "reason":      reason,
        "note":        note,
        "created_at":  now_utc(),
    })

    # Bump the cached count on the drop doc.
    await db["drops"].update_one(
        {"_id": ObjectId(drop_id)},
        {"$inc": {"report_count": 1}, "$set": {"risk_scored_at": None}},
    )

    # Self-harm-concern → hide immediately, notify ops.
    REPORT_THRESHOLD = 3
    should_hide = (reason == "self-harm-concern") or (drop.get("report_count", 0) + 1 >= REPORT_THRESHOLD)

    if should_hide and drop.get("moderation_status") != "hidden":
        await db["drops"].update_one(
            {"_id": ObjectId(drop_id)},
            {"$set": {
                "moderation_status": "flagged" if reason != "self-harm-concern" else "hidden",
                "flagged_at":        now_utc(),
            }},
        )

    # For self-harm reports, send the reporter a gentle support nudge.
    support_copy = None
    if reason == "self-harm-concern":
        support_copy = (
            "Thank you for caring enough to flag this. "
            "If you're struggling too, you can talk to someone now — we're here."
        )

    return {
        "message":      "Report received. We'll review it quickly.",
        "hidden":       bool(should_hide),
        "support_copy": support_copy,
    }
