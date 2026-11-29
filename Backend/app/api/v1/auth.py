from pymongo.errors import DuplicateKeyError
from fastapi import APIRouter, Depends, HTTPException, status, Request, Query
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from typing import Optional
from datetime import datetime, timedelta, timezone, date
from passlib.context import CryptContext
from jose import jwt
from bson import ObjectId
import secrets
import httpx
import hashlib
import re
import random

from app.database import get_database
from app.utils.user_tz import save_tz
from app.config import settings
from app.dependencies import get_current_user_id, is_super_admin_user
from app.utils.coin_service import credit_coins
from app.utils.email import send_password_reset_otp

router = APIRouter(prefix="/auth", tags=["Authentication"])

pwd_context   = CryptContext(schemes=["argon2", "bcrypt"], deprecated="auto")

def _now() -> datetime:
    return datetime.now(timezone.utc)

MINIMUM_AGE = 18

def _is_adult(dob: date) -> bool:
    """Whole-years age from a date of birth, evaluated as of today (UTC)."""
    today = _now().date()
    years = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    return years >= MINIMUM_AGE


# ─── Models ───────────────────────────────────────────────────
# Free starter coins. Not withdrawable (see WITHDRAWABLE_REASONS in utils/coin_service.py).
WELCOME_BONUS = 33

VALID_GENDERS = {'male', 'female', 'nonbinary', 'prefer_not_to_say'}

class RegisterRequest(BaseModel):
    email:         EmailStr
    password:      str
    username:      Optional[str] = None
    referral_code: Optional[str] = None   # Optional referral code during signup
    # Anonixx is 18+. Signup takes the "I'm 18 or older" tick (adult_confirmed);
    # older clients still send a date of birth, which is checked if present.
    date_of_birth:   Optional[date] = None
    adult_confirmed: bool = False
    gender:        Optional[str] = None   # required for a new account: male | female | nonbinary
    signup_source: Optional[dict] = None  # first touch: ref host, utm_*, landing page, visitor id, platform

class LoginRequest(BaseModel):
    email:    EmailStr
    password: str

class UpdateGenderRequest(BaseModel):
    gender: str  # 'male' | 'female' | 'nonbinary' | 'prefer_not_to_say'

class UpdateProfileRequest(BaseModel):
    username:       Optional[str]     = None
    email:          Optional[EmailStr]= None
    anonymous_name: Optional[str]     = None
    avatar_url:     Optional[str]     = None   # real photo URL
    bio:            Optional[str]     = None

class TokenResponse(BaseModel):
    access_token: str
    token_type:   str
    user:         dict

class UserResponse(BaseModel):
    id:             str
    email:          str
    username:       Optional[str]
    anonymous_name: Optional[str]
    created_at:     str
    age_verified:            bool = False
    bio:            Optional[str] = None
    avatar_url:     Optional[str] = None
    is_admin:       bool = False
    is_super_admin: bool = False
    gender:         Optional[str] = None
    is_premium:     bool = False
    premium_until:  Optional[str] = None
    has_password:   bool = True


# ─── Helpers ──────────────────────────────────────────────────


PUBLIC_GENDERS = {"male", "female", "nonbinary"}


def _public_gender(user: dict) -> Optional[str]:
    return user.get("gender") if user.get("gender") in PUBLIC_GENDERS else None
def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)

def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire    = _now() + (expires_delta or timedelta(days=30))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm="HS256")

_NAME_ADJECTIVES = [
    "Naughty", "Wicked", "Sultry", "Steamy", "Restless", "Tempting", "Velvet", "Midnight",
    "Hungry", "Thirsty", "Shameless", "Reckless", "Wild", "Teasing", "Silky", "Bare",
    "Sinful", "Secret", "Forbidden", "Feverish", "Breathless", "Sweaty", "Flirty", "Lustful",
    "Dirty", "Spicy", "Sticky", "Lonely", "Needy", "Greedy", "Late-Night", "Burning",
]
_NAME_NOUNS = [
    "Lover", "Tease", "Temptation", "Kiss", "Desire", "Fling", "Sin", "Crush",
    "Flame", "Touch", "Bite", "Affair", "Fantasy", "Heat", "Lips", "Moan",
    "Whisper", "Craving", "Hookup", "Thrill", "Rush", "Ache", "Sweetheart", "Stranger",
    "Muse", "Obsession", "Seduction", "Secret", "Spark", "Body", "Pulse", "Night",
]


def generate_anonymous_name(words: int = 2) -> str:
    """'Velvet Tease', or 'Wicked Velvet Tease' when two-word names are crowded."""
    adjectives = random.sample(_NAME_ADJECTIVES, words - 1)
    noun = random.choice([n for n in _NAME_NOUNS if n not in adjectives])
    return " ".join([*adjectives, noun])


async def generate_unique_anonymous_name(db, attempts: int = 12) -> str:
    """A random name nobody has: two words, then three, then (only if those run out) a number."""
    for words in (2, 3):
        for _ in range(attempts):
            name = generate_anonymous_name(words)
            if not await db["users"].find_one({"anonymous_name": name}, {"_id": 1}):
                return name
    while True:
        name = f"{generate_anonymous_name(3)} {random.randint(10, 9999)}"
        if not await db["users"].find_one({"anonymous_name": name}, {"_id": 1}):
            return name


async def _check_chosen_name(db, chosen_name: str) -> None:
    """Format, profanity, reserved-word and uniqueness checks for a public anonymous name."""
    if not _ANON_NAME_RE.match(chosen_name):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Username must be 3–30 characters — letters, numbers, spaces, dots, hyphens, underscores or emoji only",
        )
    if _contains_profanity(chosen_name):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="That username isn't allowed. Try something else.")
    if chosen_name.lower() in RESERVED_ANON_NAMES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="That username isn't allowed. Try something else.")
    name_clash = await db["users"].find_one({
        "$or": [
            {"username":       {"$regex": f"^{re.escape(chosen_name)}$", "$options": "i"}},
            {"anonymous_name": {"$regex": f"^{re.escape(chosen_name)}$", "$options": "i"}},
        ]
    })
    if name_clash:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="That username is already taken")

SIGNUP_GENDERS = {"male", "female", "nonbinary"}


def _check_gender(gender: Optional[str]) -> None:
    """New accounts pick a gender: it draws their avatar until they add a photo."""
    if gender not in SIGNUP_GENDERS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Pick your gender to join Anonixx.")


def _check_adult(dob: Optional[date], confirmed: bool) -> None:
    """Signup needs the 18+ tick; a date of birth, if an older client sends one, must be 18+ too."""
    if dob is not None and not _is_adult(dob):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Anonixx is for adults 18+")
    if dob is None and not confirmed:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Confirm you're 18 or older to join Anonixx.")


_SOURCE_KEYS = ("ref", "utm_source", "utm_medium", "utm_campaign", "landing", "vid", "platform")


def _signup_source(raw: Optional[dict], referral_code: Optional[str]) -> dict:
    """Where a new account came from, cleaned: short strings only, known keys only.
    `channel` is the one label the dashboard groups by."""
    src = {}
    for k in _SOURCE_KEYS:
        v = (raw or {}).get(k)
        if isinstance(v, str) and v.strip():
            src[k] = re.sub(r"\s+", " ", v.strip())[:120].lower() if k != "landing" else v.strip()[:120]
    if src.get("utm_source"):
        channel = src["utm_source"]
    elif referral_code:
        channel = "referral"
    elif src.get("ref"):
        channel = src["ref"]
    elif src.get("platform") in ("ios", "android", "app"):
        channel = "app"
    else:
        channel = "direct"
    src["channel"] = channel[:60]
    return src


async def _record_fingerprint(db, request: Request, user_id: str) -> None:
    """Hashed device id + IP of a new account, for spotting several accounts run by one
    person (shown to admins as "linked accounts"). Hashes only; expires after 90 days."""
    from app.utils.fingerprint import fingerprint_hash
    from app.utils.geoip import client_ip
    from app.utils.devices import remember_device
    await remember_device(db, request, user_id)
    try:
        device = request.headers.get("X-Device-Id") or ""
        ip = client_ip(request)
        await db["signup_fingerprints"].insert_one({
            "user_id": user_id,
            "device_hash": fingerprint_hash(device) if device else None,
            "ip_hash": fingerprint_hash(ip) if ip and ip not in ("127.0.0.1", "::1", "testclient") else None,
            "created_at": _now(),
        })
    except Exception:
        pass


def _adult_fields(dob: Optional[date]) -> dict:
    """How a new account records that it's 18+: the tick (self-attested), plus a DOB if given.
    The age shown on a hookup card is asked when the post is made, not here."""
    return {
        "date_of_birth": dob.isoformat() if dob else None,
        "age_verified":  True,
        "age_attested":  "dob" if dob else "signup_tick",
    }


# ─── Endpoints ────────────────────────────────────────────────
@router.post("/register", response_model=TokenResponse)
async def register(data: RegisterRequest, request: Request, db=Depends(get_database)):
    if await db["users"].find_one({"email": data.email}):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Email already registered")

    _check_adult(data.date_of_birth, data.adult_confirmed)
    _check_gender(data.gender)

    # The signup username is the public anonymous name, so apply the same rules as a later rename.
    chosen_name = (data.username or "").strip()
    if chosen_name:
        await _check_chosen_name(db, chosen_name)
        anonymous_name = chosen_name
    else:
        # No username supplied (shouldn't happen via SignUpScreen, which
        # requires one) — fall back to a random pseudonym as before.
        anonymous_name = await generate_unique_anonymous_name(db)

    user_id = ObjectId()
    user = {
        "_id":            user_id,
        "email":          data.email,
        "username":       chosen_name or data.email.split("@")[0],
        "password":       get_password_hash(data.password),
        "anonymous_name": anonymous_name,
        "interests":      [],
        "coin_balance":   0,          # Start at 0; welcome bonus credited below
        "streak_count":   0,
        **_adult_fields(data.date_of_birth),
        "gender":         data.gender if data.gender in VALID_GENDERS else None,
        "signup_source":  _signup_source(data.signup_source, data.referral_code),
        "blocked_user_ids": [],
        "created_at":     _now(),
        "updated_at":     _now(),
    }

    # Store referral code association before insert
    if data.referral_code:
        referrer = await db["users"].find_one({"referral_code": data.referral_code.upper()})
        if referrer and str(referrer["_id"]) != str(user_id):
            user["referred_by"]         = data.referral_code.upper()
            user["referred_by_user_id"] = str(referrer["_id"])

    try:
        await db["users"].insert_one(user)
    except DuplicateKeyError:   # two signups racing for one email (users.email is unique)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Email already registered")
    await _record_fingerprint(db, request, str(user_id))
    if user.get("referred_by_user_id"):
        from app.api.v1.referrals import credit_referral
        await credit_referral(db, str(user_id))

    await credit_coins(
        db          = db,
        user_id     = str(user_id),
        amount      = WELCOME_BONUS,
        reason      = "welcome_bonus",
        description = "Welcome to Anonixx 🎉",
    )

    access_token = create_access_token({"sub": str(user["_id"]), "tv": user.get("token_version", 0)})
    return {
        "access_token": access_token,
        "token_type":   "bearer",
        "user": {
            "id":             str(user["_id"]),
            "email":          user["email"],
            "username":       user["username"],
            "anonymous_name": user["anonymous_name"],
            "avatar_url":     user.get("avatar_url"),
            "is_admin":       user.get("is_admin", False),
            "is_super_admin": is_super_admin_user(user),
            "gender":         _public_gender(user),
            "coin_balance":   WELCOME_BONUS,
            "age_verified":            user.get("age_verified", False),
        },
    }


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, request: Request, db=Depends(get_database)):
    user = await db["users"].find_one({"email": data.email})
    if not user or not verify_password(data.password, user["password"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Incorrect email or password")
    from app.utils.devices import remember_device
    await remember_device(db, request, str(user["_id"]))

    access_token = create_access_token({"sub": str(user["_id"]), "tv": user.get("token_version", 0)})
    return {
        "access_token": access_token,
        "token_type":   "bearer",
        "user": {
            "id":             str(user["_id"]),
            "email":          user["email"],
            "username":       user.get("username"),
            "anonymous_name": user.get("anonymous_name"),
            "avatar_url":     user.get("avatar_url"),
            "is_admin":       user.get("is_admin", False),
            "is_super_admin": is_super_admin_user(user),
            "gender":         _public_gender(user),
            "coin_balance":   user.get("coin_balance", 0),
            "age_verified":            user.get("age_verified", False),
        },
    }


# ─── Google sign-in ───────────────────────────────────────────
class GoogleAuthRequest(BaseModel):
    id_token:      str
    date_of_birth: Optional[date] = None   # older clients; new ones send adult_confirmed
    adult_confirmed: bool = False          # the 18+ tick, required only the first time (new account)
    signup_source: Optional[dict] = None   # see RegisterRequest
    username:      Optional[str]  = None
    gender:        Optional[str]  = None
    referral_code: Optional[str]  = None


async def _verify_google_token(id_token: str) -> dict:
    client_ids = {c.strip() for c in settings.GOOGLE_CLIENT_IDS.split(",") if c.strip()}
    if not client_ids:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="Google sign-in isn't available right now.")
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            res = await client.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": id_token})
    except httpx.HTTPError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="Couldn't reach Google. Try again.")
    if res.status_code != 200:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Google sign-in failed. Try again.")
    info = res.json()
    if (
        info.get("aud") not in client_ids
        or info.get("iss") not in ("accounts.google.com", "https://accounts.google.com")
        or str(info.get("email_verified")).lower() != "true"
        or not info.get("sub")
        or not info.get("email")
    ):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Google sign-in failed. Try again.")
    return info


def _session(user: dict, **extra) -> dict:
    return {
        "access_token": create_access_token({"sub": str(user["_id"]), "tv": user.get("token_version", 0)}),
        "token_type":   "bearer",
        "user": {
            "id":             str(user["_id"]),
            "email":          user["email"],
            "username":       user.get("username"),
            "anonymous_name": user.get("anonymous_name"),
            "avatar_url":     user.get("avatar_url"),
            "is_admin":       user.get("is_admin", False),
            "is_super_admin": is_super_admin_user(user),
            "gender":         _public_gender(user),
            "coin_balance":   user.get("coin_balance", 0),
            "age_verified":   user.get("age_verified", False),
        },
        **extra,
    }


@router.post("/google")
async def google_auth(data: GoogleAuthRequest, request: Request, db=Depends(get_database)):
    """Sign in or up with a Google ID token. New users get `needs_profile` until they give a
    date of birth (18+). Their Google name and photo are never used."""
    info  = await _verify_google_token(data.id_token)
    sub   = info["sub"]
    email = info["email"].strip().lower()

    user = await db["users"].find_one({"google_sub": sub})
    if not user:
        user = await db["users"].find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}})
        if user:
            # Same verified email as a password account: link it.
            await db["users"].update_one(
                {"_id": user["_id"]},
                {"$set": {"google_sub": sub, "updated_at": _now()}},
            )
    if user:
        from app.utils.devices import remember_device
        await remember_device(db, request, str(user["_id"]))
        return _session(user, is_new=False)

    if not data.date_of_birth and not data.adult_confirmed:
        return {"needs_profile": True, "email": email}
    _check_adult(data.date_of_birth, data.adult_confirmed)
    _check_gender(data.gender)

    chosen_name = (data.username or "").strip()
    if chosen_name:
        await _check_chosen_name(db, chosen_name)
        anonymous_name = chosen_name
    else:
        anonymous_name = await generate_unique_anonymous_name(db)

    user_id = ObjectId()
    user = {
        "_id":            user_id,
        "email":          email,
        "username":       anonymous_name,
        # Unusable random password; has_password=False lets them set a real one later.
        "password":       get_password_hash(secrets.token_urlsafe(32)),
        "has_password":   False,
        "google_sub":     sub,
        "anonymous_name": anonymous_name,
        "interests":      [],
        "coin_balance":   0,
        "streak_count":   0,
        **_adult_fields(data.date_of_birth),
        "gender":         data.gender if data.gender in VALID_GENDERS else None,
        "signup_source":  {**_signup_source(data.signup_source, data.referral_code), "method": "google"},
        "blocked_user_ids": [],
        "created_at":     _now(),
        "updated_at":     _now(),
    }
    if data.referral_code:
        referrer = await db["users"].find_one({"referral_code": data.referral_code.upper()})
        if referrer:
            user["referred_by"]         = data.referral_code.upper()
            user["referred_by_user_id"] = str(referrer["_id"])

    await db["users"].insert_one(user)
    await _record_fingerprint(db, request, str(user_id))
    if user.get("referred_by_user_id"):
        from app.api.v1.referrals import credit_referral
        await credit_referral(db, str(user_id))
    await credit_coins(
        db          = db,
        user_id     = str(user_id),
        amount      = WELCOME_BONUS,
        reason      = "welcome_bonus",
        description = "Welcome to Anonixx 🎉",
    )
    user["coin_balance"] = WELCOME_BONUS
    return _session(user, is_new=True)


@router.post("/token", response_model=TokenResponse)
async def login_for_access_token(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db=Depends(get_database),
):
    user = await db["users"].find_one({"email": form_data.username})
    if not user or not verify_password(form_data.password, user.get("password", "")):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    access_token = create_access_token({"sub": str(user["_id"]), "tv": user.get("token_version", 0)})
    return {
        "access_token": access_token,
        "token_type":   "bearer",
        "user": {
            "id":             str(user["_id"]),
            "email":          user["email"],
            "username":       user.get("username"),
            "anonymous_name": user.get("anonymous_name"),
            "avatar_url":     user.get("avatar_url"),
            "is_admin":       user.get("is_admin", False),
            "is_super_admin": is_super_admin_user(user),
            "gender":         _public_gender(user),
            "coin_balance":   user.get("coin_balance", 0),
            "age_verified":            user.get("age_verified", False),
        },
    }


@router.get("/me", response_model=UserResponse)
async def get_current_user(
    tz: Optional[str] = Query(None, max_length=64),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_database),
):
    if tz:
        await save_tz(db, current_user_id, tz)
    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    return {
        "id":             str(user["_id"]),
        "email":          user["email"],
        "username":       user.get("username"),
        "anonymous_name": user.get("anonymous_name"),
        "bio":            user.get("bio"),
        "avatar_url":     user.get("avatar_url"),
        "created_at":     user["created_at"].isoformat(),
        "age_verified":            user.get("age_verified", False),
        "is_admin":       bool(user.get("is_admin", False)),
        "is_super_admin": is_super_admin_user(user),
        "gender":         _public_gender(user),
        "is_premium":     _premium_running(user),
        "premium_until":  user["premium_until"].isoformat() if user.get("premium_until") else None,
        "has_password":   user.get("has_password", True),
    }


def _premium_running(user: dict) -> bool:
    if not user.get("is_premium"):
        return False
    until = user.get("premium_until")
    if not until:
        return True
    if until.tzinfo is None:
        until = until.replace(tzinfo=timezone.utc)
    return until > datetime.now(timezone.utc)


# ─── Anonymous name helpers ───────────────────────────────────
# Letters, numbers, . - _ and emoji (including joiners, so flags and skin tones work).
_ANON_CHARS = (
    r'[a-zA-Z0-9._\-'
    r'\U0001F300-\U0001FAFF'   # symbols & pictographs (incl. extended-A)
    r'\U00002600-\U000027BF'   # misc symbols & dingbats
    r'\U0001F1E6-\U0001F1FF'   # regional indicators (flag emoji)
    r'\U0000FE0F\U0000200D'    # variation selector-16 + zero-width joiner
    r']'
)
# Single spaces allowed between parts ("Sweet Spot"); total length 3-30.
_ANON_NAME_RE = re.compile(rf'^(?=.{{3,30}}$){_ANON_CHARS}+(?: {_ANON_CHARS}+)*$')

# Reserved for official Anonixx-posted drops (see drops.py's ADMIN_DROP_NAME)
# — no regular user may claim it as their anonymous_name.
RESERVED_ANON_NAMES = {"anonixx"}

_PROFANITY_BLOCKLIST = {
    "nigger","nigga","faggot","chink","spic","kike","retard",
    "cunt","whore","bitch","slut","rape","penis","vagina","porn",
    "sex","naked","nude","ass","fuck","shit","damn","cock","dick",
}

def _contains_profanity(name: str) -> bool:
    lower = name.lower()
    return any(word in lower for word in _PROFANITY_BLOCKLIST)

NAME_CHANGE_COOLDOWN_DAYS = 30


@router.get("/check-name")
async def check_anonymous_name(
    name: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_database),
):
    """Real-time availability check for anonymous names (used in onboarding + profile edit)."""
    name = name.strip()
    if not name:
        return {"available": False, "reason": "empty"}

    if not _ANON_NAME_RE.match(name):
        return {
            "available": False,
            "reason":    "invalid",
            "message":   "3–30 chars · letters, numbers, spaces, dots, hyphens or emoji",
        }

    if _contains_profanity(name):
        return {"available": False, "reason": "profanity", "message": "That name isn't allowed"}

    if name.lower() in RESERVED_ANON_NAMES:
        return {"available": False, "reason": "reserved", "message": "That name isn't allowed"}

    existing = await db["users"].find_one(
        {
            "anonymous_name": {"$regex": f"^{re.escape(name)}$", "$options": "i"},
            "_id": {"$ne": ObjectId(current_user_id)},
        }
    )
    return {"available": existing is None}


@router.put("/update-profile")
async def update_profile(
    data: UpdateProfileRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_database),
):
    """Update username, email, anonymous name (cooldown + unique), photo or preset avatar."""
    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")

    update: dict = {}

    # ── Username ──────────────────────────────────────────────
    if data.username is not None:
        uname = data.username.strip()
        if not re.match(r'^[a-zA-Z0-9_]{3,30}$', uname):
            raise HTTPException(400, detail="Username must be 3–30 chars, letters/numbers/underscores only")
        clash = await db["users"].find_one(
            {"username": uname, "_id": {"$ne": ObjectId(current_user_id)}}
        )
        if clash:
            raise HTTPException(400, detail="Username already taken")
        update["username"] = uname

    # ── Email ─────────────────────────────────────────────────
    if data.email is not None:
        new_email = str(data.email).strip().lower()
        clash = await db["users"].find_one(
            {"email": new_email, "_id": {"$ne": ObjectId(current_user_id)}}
        )
        if clash:
            raise HTTPException(400, detail="Email already in use by another account")
        update["email"] = new_email

    # ── Anonymous name ────────────────────────────────────────
    if data.anonymous_name is not None:
        aname = data.anonymous_name.strip()
        if not _ANON_NAME_RE.match(aname):
            raise HTTPException(400, detail="Name must be 3–30 chars. Letters, numbers, spaces, dots, hyphens or emoji.")
        if _contains_profanity(aname):
            raise HTTPException(400, detail="That name isn't allowed. Try something else.")
        if aname.lower() in RESERVED_ANON_NAMES:
            raise HTTPException(400, detail="That name isn't allowed. Try something else.")

        # 30-day cooldown (skip on first-time set)
        changed_at = user.get("anonymous_name_changed_at")
        if changed_at and user.get("anonymous_name") != generate_anonymous_name.__doc__:
            if isinstance(changed_at, str):
                changed_at = datetime.fromisoformat(changed_at)
            if getattr(changed_at, "tzinfo", None) is None:
                changed_at = changed_at.replace(tzinfo=timezone.utc)
            elapsed = _now() - changed_at
            if elapsed < timedelta(days=NAME_CHANGE_COOLDOWN_DAYS):
                days_left = NAME_CHANGE_COOLDOWN_DAYS - elapsed.days
                raise HTTPException(
                    400,
                    detail=f"You can change your name again in {days_left} day{'s' if days_left != 1 else ''}."
                )

        clash = await db["users"].find_one(
            {
                "anonymous_name": {"$regex": f"^{re.escape(aname)}$", "$options": "i"},
                "_id": {"$ne": ObjectId(current_user_id)},
            }
        )
        if clash:
            raise HTTPException(400, detail="That name is taken. Try something different.")

        update["anonymous_name"]            = aname
        update["anonymous_name_changed_at"] = _now()

    # ── Profile photo URL ─────────────────────────────────────
    if data.avatar_url is not None:
        update["avatar_url"] = data.avatar_url

    if data.bio is not None:
        bio = data.bio.strip()
        if len(bio) > 160:
            raise HTTPException(400, detail="Keep your bio under 160 characters.")
        from app.utils.moderation import violates_policy, MODERATION_ERROR
        if violates_policy(bio):
            raise HTTPException(400, detail=MODERATION_ERROR)
        update["bio"] = bio

    if not update:
        return {"message": "Nothing to update"}

    update["updated_at"] = _now()
    await db["users"].update_one({"_id": ObjectId(current_user_id)}, {"$set": update})

    refreshed = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    return {
        "username":       refreshed.get("username"),
        "email":          refreshed.get("email"),
        "anonymous_name": refreshed.get("anonymous_name"),
        "avatar_url":     refreshed.get("avatar_url"),
        "bio":            refreshed.get("bio"),
    }


@router.put("/gender")
async def update_gender(
    data: UpdateGenderRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_database),
):
    if data.gender not in VALID_GENDERS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid gender value")

    result = await db["users"].update_one(
        {"_id": ObjectId(current_user_id)},
        {"$set": {"gender": data.gender, "updated_at": _now()}},
    )
    if result.matched_count == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")

    return {"message": "Gender updated", "gender": data.gender}


@router.post("/logout")
async def logout(current_user_id: str = Depends(get_current_user_id)):
    return {"message": "Logged out successfully", "status": "success"}


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password:     str

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    email:        EmailStr
    otp:          str
    new_password: str


@router.put("/change-password")
async def change_password(
    data: ChangePasswordRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_database),
):
    if len(data.new_password) < 8:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="New password must be at least 8 characters")

    if data.current_password == data.new_password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="New password must differ from current password")

    user = await db["users"].find_one({"_id": ObjectId(current_user_id)})
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")

    # Google-only accounts have no password to confirm; they are setting their first one.
    if user.get("has_password", True) and not verify_password(data.current_password, user["password"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect")

    # Bumping the version signs out every other device; this one gets a fresh token.
    tv = user.get("token_version", 0) + 1
    await db["users"].update_one(
        {"_id": ObjectId(current_user_id)},
        {"$set": {"password": get_password_hash(data.new_password), "has_password": True, "token_version": tv, "updated_at": _now()}},
    )
    return {
        "message": "Password changed successfully",
        "access_token": create_access_token({"sub": current_user_id, "tv": tv}),
    }


# ─── Helpers ──────────────────────────────────────────────────
OTP_TTL_MINUTES  = 15
OTP_MAX_ATTEMPTS = 5

def _generate_otp() -> str:
    """Cryptographically secure 6-digit OTP."""
    return str(secrets.randbelow(900_000) + 100_000)

def _hash_otp(otp: str) -> str:
    return hashlib.sha256(otp.encode()).hexdigest()


@router.post("/forgot-password")
async def forgot_password(data: ForgotPasswordRequest, db=Depends(get_database)):
    """Always 200, so nobody can tell whether an email is registered."""
    user = await db["users"].find_one({"email": data.email})
    if user:
        otp     = _generate_otp()
        expires = _now() + timedelta(minutes=OTP_TTL_MINUTES)

        await db["users"].update_one(
            {"_id": user["_id"]},
            {"$set": {
                "reset_otp_hash":     _hash_otp(otp),
                "reset_otp_expires":  expires,
                "reset_otp_attempts": 0,
            }},
        )
        send_password_reset_otp(str(user["email"]), otp)

    return {"message": "If that email is registered, a reset code is on its way."}


@router.post("/reset-password")
async def reset_password(data: ResetPasswordRequest, db=Depends(get_database)):
    if len(data.new_password) < 8:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Password must be at least 8 characters")

    user = await db["users"].find_one({"email": data.email})
    if not user or not user.get("reset_otp_hash"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid or expired code")

    # Check expiry
    expires = user.get("reset_otp_expires")
    if not expires or _now() > expires.replace(tzinfo=timezone.utc):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Code has expired. Request a new one.")

    # Check attempt limit
    attempts = user.get("reset_otp_attempts", 0)
    if attempts >= OTP_MAX_ATTEMPTS:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many attempts. Request a new code.")

    # Verify OTP
    if _hash_otp(data.otp.strip()) != user["reset_otp_hash"]:
        await db["users"].update_one(
            {"_id": user["_id"]},
            {"$inc": {"reset_otp_attempts": 1}},
        )
        remaining = OTP_MAX_ATTEMPTS - attempts - 1
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"Incorrect code. {remaining} attempt{'s' if remaining != 1 else ''} left.",
        )

    # Success — update password, clear OTP fields
    await db["users"].update_one(
        {"_id": user["_id"]},
        {
            "$set":   {"password": get_password_hash(data.new_password), "has_password": True, "updated_at": _now()},
            "$unset": {"reset_otp_hash": "", "reset_otp_expires": "", "reset_otp_attempts": ""},
            "$inc":   {"token_version": 1},
        },
    )
    return {"message": "Password reset successfully"}
