"""Ad targeting: interests, places, hours, price, and the automatic checks every ad gets.

Interests are learned quietly from what people do with drops (utils/taste.py stores them as
"ad:<id>" features) and from the ads they tap. Advertisers only ever see totals, never people.
"""
import re
from datetime import datetime, timezone
from typing import Iterable, Optional
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx

from app.utils.search_safety import blocked as unsafe_term

# id -> label, 18+ only, the words that show it in a drop or an ad, and taste features that hint at it.
INTERESTS: dict = {
    "dating":    {"label": "Dating & hookups", "adult": False,
                  "words": {"hookup", "hook up", "link up", "linkup", "date", "dating", "tinder", "situationship",
                            "one night", "fwb", "friends with benefits", "single", "lonely tonight"},
                  "links": ("kind:hookup", "topic:love", "topic:relationships", "topic:desire")},
    "toys":      {"label": "Toys & gear", "adult": True,
                  "words": {"toy", "toys", "sex toy", "sex toys", "dildo", "dildos", "vibrator", "vibrators", "lube",
                            "lubricant", "strap on", "strapon", "butt plug", "fleshlight", "cock ring", "bullet vibe"},
                  "links": ()},
    "lingerie":  {"label": "Lingerie", "adult": True,
                  "words": {"lingerie", "panties", "panty", "thong", "thongs", "bra", "bras", "stockings", "garter",
                            "negligee", "bodysuit", "nightie", "g string", "gstring"},
                  "links": ()},
    "kink":      {"label": "Kink & fetish", "adult": True,
                  "words": {"kink", "kinky", "fetish", "bdsm", "handcuffs", "bondage", "roleplay", "role play",
                            "domme", "submissive", "spanking"},
                  "links": ()},
    "health":    {"label": "Sexual health", "adult": True,
                  "words": {"condom", "condoms", "prep", "std", "stds", "sti", "stis", "hiv", "clinic", "pregnant",
                            "pregnancy", "p2", "contraceptive", "contraceptives", "morning after", "family planning"},
                  "links": ()},
    "nightlife": {"label": "Nightlife & parties", "adult": False,
                  "words": {"club", "clubbing", "party", "parties", "bar", "drinks", "rave", "lounge", "dj", "shots",
                            "turn up", "sherehe", "bottle", "night out"},
                  "links": ()},
    "beauty":    {"label": "Beauty & grooming", "adult": False,
                  "words": {"makeup", "make up", "lipstick", "nails", "lashes", "skincare", "skin care", "perfume",
                            "cologne", "wig", "wigs", "braids", "salon", "barber", "beard", "spa", "massage"},
                  "links": ()},
    "fashion":   {"label": "Fashion", "adult": False,
                  "words": {"outfit", "outfits", "dress", "dresses", "heels", "sneakers", "shoes", "drip", "fashion",
                            "clothes", "jeans", "mtumba"},
                  "links": ()},
    "fitness":   {"label": "Fitness", "adult": False,
                  "words": {"gym", "workout", "work out", "fitness", "abs", "six pack", "squats", "protein",
                            "weight loss", "yoga"},
                  "links": ()},
    "gifts":     {"label": "Gifts & flowers", "adult": False,
                  "words": {"gift", "gifts", "flowers", "roses", "valentine", "valentines", "anniversary", "birthday",
                            "surprise", "chocolate", "chocolates", "teddy"},
                  "links": ()},
    "food":      {"label": "Food & delivery", "adult": False,
                  "words": {"food", "pizza", "burger", "dinner", "lunch", "restaurant", "delivery", "glovo",
                            "uber eats", "nyama choma", "kfc", "cooking"},
                  "links": ()},
    "travel":    {"label": "Travel & getaways", "adult": False,
                  "words": {"trip", "travel", "getaway", "staycation", "beach", "airbnb", "hotel", "vacation",
                            "holiday", "road trip", "safari"},
                  "links": ()},
    "money":     {"label": "Money & side hustles", "adult": False,
                  "words": {"hustle", "side hustle", "business", "invest", "investing", "savings", "salary", "rent"},
                  "links": ("topic:money", "topic:work")},
    "tech":      {"label": "Phones & tech", "adult": False,
                  "words": {"phone", "iphone", "samsung", "laptop", "gadget", "gadgets", "gaming", "ps5",
                            "playstation", "airpods"},
                  "links": ()},
    "students":  {"label": "Students & campus", "adult": False,
                  "words": {"campus", "comrade", "comrades", "exams", "hostel", "lecturer", "semester", "uni",
                            "university", "college"},
                  "links": ("topic:school",)},
}
ADULT_INTERESTS = {k for k, v in INTERESTS.items() if v["adult"]}
INTEREST_MIN = 3.0          # about one like's worth of taste
VIEWER_INTERESTS = 6        # strongest interests kept per person
SURCHARGE_PCT = 20          # per targeting layer: places, then interests and audiences
MIN_AUDIENCE = 100          # narrower than this can't run: nobody gets singled out
GOALS = {"reach", "taps"}

_WORD_TO_INTEREST = {w: k for k, v in INTERESTS.items() for w in v["words"]}
_INTEREST_RX = re.compile(
    r"\b(" + "|".join(re.escape(w) for w in sorted(_WORD_TO_INTEREST, key=len, reverse=True)) + r")\b"
)


def interests_in(*texts: Optional[str]) -> list:
    """Interest ids a piece of text is about."""
    text = " ".join(t for t in texts if isinstance(t, str)).lower()
    if not text:
        return []
    return sorted({_WORD_TO_INTEREST[m] for m in _INTEREST_RX.findall(text)})


def clean_interests(values: Optional[Iterable]) -> list:
    return sorted({v for v in (values or []) if v in INTERESTS})


def viewer_interests(taste: dict) -> list:
    """The interests someone is clearly into, strongest first."""
    scores = {}
    for k, v in INTERESTS.items():
        s = taste.get(f"ad:{k}", 0.0) + 0.5 * sum(taste.get(f, 0.0) for f in v["links"])
        if s >= INTEREST_MIN:
            scores[k] = s
    return [k for k, _ in sorted(scores.items(), key=lambda kv: -kv[1])[:VIEWER_INTERESTS]]


# ── places ──
def norm(name: Optional[str]) -> str:
    s = re.sub(r"\(.*?\)", " ", (name or "").lower())
    s = re.sub(r"\b(county|state|province|region|city|governorate|district)\b", " ", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def clean_label(name: Optional[str]) -> Optional[str]:
    s = re.sub(r"\s*\(.*?\)", "", name or "").strip()
    return s[:60] or None


def place_keys(cc: Optional[str], region: Optional[str], city: Optional[str]) -> tuple:
    """("KE:nairobi", "KE:nairobi:westlands"), either may be None."""
    r = norm(region)
    if not cc or not r:
        return None, None
    c = norm(city)
    return f"{cc}:{r}", (f"{cc}:{r}:{c}" if c else None)


_PLACE_KEY = re.compile(r"^[A-Z]{2}:[a-z0-9]{1,60}(?::[a-z0-9]{1,60})?$")


def clean_places(values: Optional[Iterable]) -> list:
    return sorted({v for v in (values or []) if isinstance(v, str) and _PLACE_KEY.match(v)})[:50]


# ── hours ──
# Single-time-zone countries, for viewers whose device didn't send one (older app builds).
COUNTRY_TZ = {
    "Kenya": "Africa/Nairobi", "Tanzania": "Africa/Dar_es_Salaam", "Uganda": "Africa/Kampala", "Rwanda": "Africa/Kigali",
    "Ethiopia": "Africa/Addis_Ababa", "Somalia": "Africa/Mogadishu", "Nigeria": "Africa/Lagos", "Ghana": "Africa/Accra",
    "South Africa": "Africa/Johannesburg", "Zambia": "Africa/Lusaka", "Zimbabwe": "Africa/Harare", "Malawi": "Africa/Blantyre",
    "Egypt": "Africa/Cairo", "Morocco": "Africa/Casablanca", "Cameroon": "Africa/Douala", "Senegal": "Africa/Dakar",
    "Ivory Coast": "Africa/Abidjan", "United Kingdom": "Europe/London", "Ireland": "Europe/Dublin", "Germany": "Europe/Berlin",
    "France": "Europe/Paris", "Netherlands": "Europe/Amsterdam", "Italy": "Europe/Rome", "Spain": "Europe/Madrid",
    "India": "Asia/Kolkata", "Pakistan": "Asia/Karachi", "Philippines": "Asia/Manila", "United Arab Emirates": "Asia/Dubai",
    "Saudi Arabia": "Asia/Riyadh", "Qatar": "Asia/Qatar", "Japan": "Asia/Tokyo", "South Korea": "Asia/Seoul",
}


def local_hour(tz: Optional[str]) -> Optional[int]:
    if not tz or not isinstance(tz, str) or len(tz) > 64:
        return None
    try:
        return datetime.now(ZoneInfo(tz)).hour
    except Exception:
        return None


def in_hours(start: Optional[int], end: Optional[int], hour: Optional[int]) -> bool:
    """start..end in the viewer's own time; end is exclusive and may wrap past midnight."""
    if start is None or end is None or hour is None or start == end:
        return True
    return start <= hour < end if start < end else hour >= start or hour < end


def clean_hour(v) -> Optional[int]:
    return v if isinstance(v, int) and 0 <= v <= 23 else None


# ── price ──
def layers(places: list, interests: list, audiences: bool) -> int:
    return int(bool(places)) + int(bool(interests) or audiences)


def rate_for(base: int, n_layers: int) -> int:
    return -(-base * (100 + SURCHARGE_PCT * n_layers) // 100)


# ── automatic checks ──
_BANNED = {
    "escort", "escorts", "call girl", "call girls", "happy ending", "sex for money", "pay for sex",
    "weed", "cocaine", "mdma", "molly", "meth", "bhang", "ganja", "kush", "shrooms", "heroin",
    "gun", "guns", "firearm", "firearms", "pistol", "ammo",
    "double your money", "guaranteed returns", "guaranteed profit", "binary options", "get rich quick", "ponzi",
    "fake id", "fake documents", "hack account", "hack whatsapp", "spy on", "fixed matches", "sure odds",
}
_FLAGGED = {"loan", "loans", "crypto", "bitcoin", "forex", "investment", "earn daily", "betting", "casino"}
_BANNED_RX = re.compile(r"\b(" + "|".join(re.escape(w) for w in sorted(_BANNED, key=len, reverse=True)) + r")\b")
_FLAGGED_RX = re.compile(r"\b(" + "|".join(re.escape(w) for w in sorted(_FLAGGED, key=len, reverse=True)) + r")\b")


def text_problem(*texts: Optional[str]) -> Optional[str]:
    """A reason the ad can't run, or None."""
    text = " ".join(t for t in texts if isinstance(t, str))
    if not text.strip():
        return None
    if unsafe_term(text) or _BANNED_RX.search(text.lower()):
        return "This ad can't run on Anonixx."
    return None


def text_flags(*texts: Optional[str]) -> list:
    text = " ".join(t for t in texts if isinstance(t, str)).lower()
    return ["money_claims"] if _FLAGGED_RX.search(text) else []


async def link_flags(url: Optional[str], blocked_host) -> list:
    """Opens the link the way a viewer would. Problems are flagged for review, never blocking."""
    if not url or not url.startswith("https://"):
        return []
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers={"User-Agent": "AnonixxAdCheck/1.0"}) as c:
            async with c.stream("GET", url) as r:
                final = (urlparse(str(r.url)).hostname or "").lower().removeprefix("www.")
                flags = [] if r.status_code < 400 else ["link_broken"]
                if final and blocked_host(final):
                    flags.append("link_redirects")
                return flags
    except Exception:
        return ["link_broken"]


def now_utc() -> datetime:
    return datetime.now(timezone.utc)
