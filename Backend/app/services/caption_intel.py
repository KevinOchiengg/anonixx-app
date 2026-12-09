"""Caption intelligence for official video and photo drops.

Reads a video from sampled frames (plus its speech, when there is any) or a post's photos, names what is actually on
screen and its emotional pull, and writes caption options in the Anonixx voice. For official drops
it may attach one verified affiliate offer, but only when the video genuinely fits it.

Rules kept in code, not left to the model:
- Explicit videos and anyone who may be under 18 get no AI captions (explicit ones use the caption bank).
- Only active, non-adult offers from the catalogue can be matched; the offer id must come back exactly.
- Every caption passes the content filters; commercial captions carry the disclosure separately.
"""
import asyncio
import base64
import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from typing import Optional

import anthropic
from bson import ObjectId

from app.config import settings
from app.tasks.video_compressor import probe
from app.utils.audio_extract import ExtractError, _ffmpeg, extract_audio
from app.utils.contact_filter import contains_contact_info
from app.utils.moderation import violates_policy

log = logging.getLogger(__name__)

SETTINGS_ID = "caption_engine"
DISCLOSURE = "Anonixx may earn a commission if you buy through this link."
FRAME_EDGE = 768
TRANSCRIPT_SECONDS = 120
# Sonnet 5.5 list prices per token, for the cost estimate stored with each analysis.
PRICE_IN, PRICE_OUT = 2.0 / 1e6, 10.0 / 1e6
_FALLBACK_MODELS = {"claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-sonnet-5-5"}

EMOTIONS = [
    "desire", "attraction", "admiration", "romance", "intimacy", "curiosity", "excitement", "humour",
    "playfulness", "confidence", "self_expression", "relaxation", "adventure", "luxury", "nostalgia",
    "aspiration", "belonging", "self_indulgence", "surprise", "social_tension",
]
STYLES = ["curiosity", "emotional", "flirty", "engagement", "commercial"]
OBJECTIVES = ["engagement", "desire", "discovery", "conversion"]
CTA_TYPES = ["engagement", "romance", "product", "booking", "connection", "confession", "none"]
TONES = [
    "playful", "cheeky", "flirty", "romantic", "mysterious", "bold", "humorous", "provocative",
    "emotional", "luxury", "casual", "direct",
]
DEFAULTS = {
    "enabled": True,
    "tones": ["playful", "flirty"],
    "objective": "auto",          # auto | engagement | desire | discovery | conversion
    "emoji": "light",             # none | light | lots
    "max_length": 220,
    "options": 4,                 # 3-5
    "affiliate": True,
    "categories": [],             # empty = every offer category
    "frames": 8,
}
# Overused openers the brief calls out: allowed now and then, never the default.
TIRED = ["things are heating up", "who's ready", "you deserve this", "be honest", "wait until you see", "it's getting hot"]
_DEGRADING = re.compile(
    r"\b(slut|whore|bitch|hoe|thot|(her|his|my|your|their) property|property of|belongs? to (him|her|me|you)|"
    r"owns? (her|him|you)|owned (her|him|you)|make (her|him)|mine now|(she|he) is mine|(she|he)'s mine|can'?t say no|"
    r"no choice|whether (she|he) likes it)\b", re.I)
REPEAT_LIMIT = 0.8


class EngineUnavailable(Exception):
    """No API key, or the caption engine is switched off."""


class EngineFailed(Exception):
    """The video couldn't be read, or the model call failed."""


# ── settings ──────────────────────────────────────────────────────────

async def load_settings(db) -> dict:
    doc = await db["admin_settings"].find_one({"_id": SETTINGS_ID}) or {}
    return {**DEFAULTS, **{k: v for k, v in doc.items() if k in DEFAULTS}}


async def save_settings(db, patch: dict) -> dict:
    clean = {}
    for k, v in patch.items():
        if k not in DEFAULTS or v is None:
            continue
        if k == "tones":
            v = [t for t in v if t in TONES][:3] or DEFAULTS["tones"]
        elif k == "objective" and v not in ("auto", *OBJECTIVES):
            continue
        elif k == "emoji" and v not in ("none", "light", "lots"):
            continue
        elif k == "max_length":
            v = max(60, min(500, int(v)))
        elif k == "options":
            v = max(3, min(5, int(v)))
        elif k == "frames":
            v = max(4, min(12, int(v)))
        clean[k] = v
    await db["admin_settings"].update_one({"_id": SETTINGS_ID}, {"$set": clean}, upsert=True)
    return await load_settings(db)


# ── reading the video ─────────────────────────────────────────────────

async def _frame(url: str, at: Optional[float]) -> Optional[bytes]:
    """One JPEG, at most FRAME_EDGE wide: a video frame at `at` seconds, or a photo (at=None)."""
    seek = ["-ss", f"{at:.2f}"] if at is not None else []
    proc = await asyncio.create_subprocess_exec(
        _ffmpeg(), "-hide_banner", "-nostdin", *seek, "-i", url, "-frames:v", "1",
        "-vf", f"scale='min({FRAME_EDGE},iw)':-2", "-q:v", "5", "-f", "image2pipe", "-vcodec", "mjpeg", "-",
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), 60)
    except asyncio.TimeoutError:
        proc.kill()
        return None
    return out if proc.returncode == 0 and len(out) > 1000 else None


async def _frames(url: str, start: float, end: float, count: int) -> list[tuple[float, bytes]]:
    span = max(0.5, end - start)
    times = [start + span * (i + 0.5) / count for i in range(count)]
    out = []
    for t in times:   # one at a time: keeps memory flat on a small server
        jpg = await _frame(url, t)
        if jpg:
            out.append((round(t, 1), jpg))
    return out


async def _transcript(url: str, start: float, end: float) -> str:
    from app.api.v1.studio import _whisper
    if not (settings.CF_ACCOUNT_ID and (settings.CF_AI_TOKEN or settings.CF_STREAM_TOKEN)):
        return ""
    try:
        audio, _ = await extract_audio(url, start, min(end, start + TRANSCRIPT_SECONDS), channels=1, bitrate="48k")
        result = await _whisper(audio, None)
    except (ExtractError, Exception):
        return ""
    return (result.get("text") or "").strip()[:2000]


# ── the model call ────────────────────────────────────────────────────

SYSTEM = f"""You write captions for Anonixx, an anonymous app for confessions, desire, dating and connection (adults only).

Voice: playful, flirtatious, confident, mysterious, cheeky, curious, now and then provocative. Sounds like a sharp, warm person typing at night, never like marketing. Short sentences. Specific to what is on screen.

You are shown either frames sampled in order across one video (sometimes with a transcript of its speech) or the photos of one post, in order. Work only from what you can see and the transcript.
- Report observed facts separately from interpretation. If something is unclear, say so in "uncertain" and write a more general caption instead of guessing.
- Never invent dialogue, names, relationships, ages, prices, discounts, product benefits or what happens off screen.
- Never imply that people in the video are a couple, are intimate, or consent to anything you cannot see.
- Never use possessive, coercive or degrading language. Desire is always mutual and adult.
- If anyone might be under 18, set minor_concern to true.
- adult_status: "explicit" for nudity of genitals or sexual activity, "suggestive" for sensual or revealing but not explicit, "non_explicit" otherwise, "unclear" when you can't tell.
- Don't stereotype viewers by gender. Different people want different things: to feel attractive, appreciated, desired, cared for, adventurous, confident, relaxed, close to someone, or to try something new.

Emotions: pick one primary and up to two secondary from: {", ".join(EMOTIONS)}.

Captions: write the number asked for. Make them differ for real: different opening hook, emotional angle, sentence shape, tone, length and CTA. Styles:
- curiosity: stops the scroll and makes people want to watch.
- emotional: lets the viewer imagine being there.
- flirty: playful tension, never explicit.
- engagement: one honest question about this exact video that people will want to answer.
- commercial: only when an offer from the catalogue truly fits the video. Use only that offer's approved claims; mention no prices or discounts.
Each caption gets one CTA that fits it, or none. Don't lean on tired openers like: {"; ".join(TIRED)}.

social_caption: one calm version safe for Instagram, TikTok and X: no innuendo, no links, no offer.

Write in English. Follow the tone, emoji and length settings in the request."""


def _schema(offer_ids: list[str]) -> dict:
    s = {"type": "string"}
    strs = {"type": "array", "items": s}
    return {
        "type": "object",
        "properties": {
            "scene": {
                "type": "object",
                "properties": {
                    "summary": s, "people_count": {"type": "integer"}, "setting": s,
                    "activities": strs, "objects": strs, "products": strs,
                    "beginning": s, "middle": s, "end": s,
                },
                "required": ["summary", "people_count", "setting", "activities", "objects", "products", "beginning", "middle", "end"],
                "additionalProperties": False,
            },
            "uncertain": strs,
            "adult_status": {"type": "string", "enum": ["non_explicit", "suggestive", "explicit", "unclear"]},
            "minor_concern": {"type": "boolean"},
            "primary_emotion": {"type": "string", "enum": EMOTIONS},
            "secondary_emotions": {"type": "array", "items": {"type": "string", "enum": EMOTIONS}},
            "audience_motivations": strs,
            "content_category": s,
            "confidence": {"type": "number"},
            "captions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "style": {"type": "string", "enum": STYLES},
                        "objective": {"type": "string", "enum": OBJECTIVES},
                        "hook_type": s,
                        "text": s,
                        "cta": s,
                        "cta_type": {"type": "string", "enum": CTA_TYPES},
                    },
                    "required": ["style", "objective", "hook_type", "text", "cta", "cta_type"],
                    "additionalProperties": False,
                },
            },
            "offer_id": {"type": "string", "enum": ["", *offer_ids]},
            "offer_reason": s,
            "social_caption": s,
        },
        "required": [
            "scene", "uncertain", "adult_status", "minor_concern", "primary_emotion", "secondary_emotions",
            "audience_motivations", "content_category", "confidence", "captions", "offer_id", "offer_reason",
            "social_caption",
        ],
        "additionalProperties": False,
    }


def _request_text(cfg: dict, transcript: str, offers: list[dict], avoid: list[str], media_line: str) -> str:
    count = cfg["options"]
    lines = [
        media_line,
        f"Transcript: {transcript}" if transcript else "Transcript: none.",
        f"Write {count} captions. Tone: {' + '.join(cfg['tones'])}. Emoji: {cfg['emoji']}. Each caption at most {cfg['max_length']} characters.",
    ]
    if cfg["objective"] != "auto":
        lines.append(f"Main objective for this post: {cfg['objective']}.")
    if offers:
        lines.append("Offer catalogue (use at most one, only if it truly fits; otherwise offer_id empty and no commercial caption):")
        for o in offers:
            claims = "; ".join(o.get("approved_claims") or []) or "no claims approved: describe it only by name"
            lines.append(f'- id {o["id"]}: {o["title"]} ({", ".join(o["categories"]) or "general"}). Approved claims: {claims}')
    else:
        lines.append("No offers available: offer_id empty and no commercial caption.")
    if avoid:
        lines.append("Recently used openings and CTAs, don't reuse them: " + " | ".join(avoid[:40]))
    return "\n".join(lines)


async def _call(images: list[tuple[float, bytes]], text: str, offer_ids: list[str]) -> tuple[dict, dict]:
    if not settings.ANTHROPIC_API_KEY:
        raise EngineUnavailable()
    model = settings.CAPTION_AI_MODEL or "claude-sonnet-5-5"
    client = anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY, timeout=120.0, max_retries=2)
    content = [
        {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(jpg).decode()}}
        for _, jpg in images
    ] + [{"type": "text", "text": text}]
    extra = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"} if model in _FALLBACK_MODELS else {}
    try:
        response = await client.beta.messages.create(
            model=model,
            max_tokens=8000,
            system=[{"type": "text", "text": SYSTEM, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": content}],
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": _schema(offer_ids)}},
            **extra,
        )
    except anthropic.AuthenticationError as e:
        raise EngineUnavailable() from e
    except (anthropic.RateLimitError, anthropic.APIConnectionError, anthropic.APIStatusError) as e:
        raise EngineFailed(f"The caption service didn't answer: {e}") from e
    if response.stop_reason == "refusal":
        raise EngineFailed("The caption service declined this video.")
    raw = "".join(b.text for b in response.content if b.type == "text")
    try:
        data = json.loads(raw)
    except ValueError as e:
        raise EngineFailed("The caption service sent back something unreadable.") from e
    u = response.usage
    usage = {
        "model": response.model,
        "input_tokens": u.input_tokens + (u.cache_read_input_tokens or 0) + (u.cache_creation_input_tokens or 0),
        "output_tokens": u.output_tokens,
        "cost_usd": round((u.input_tokens + (u.cache_creation_input_tokens or 0) * 1.25 + (u.cache_read_input_tokens or 0) * 0.1)
                          * PRICE_IN + u.output_tokens * PRICE_OUT, 4),
    }
    return data, usage


# ── catalogue, history and checks ─────────────────────────────────────

async def _offers(db, cfg: dict) -> list[dict]:
    """Active, non-adult affiliate offers. Adult offers stay with the ad system's mature placements."""
    now = datetime.now(timezone.utc)
    q = {"ad_type": "affiliate", "active": True, "adult": {"$ne": True},
         "$and": [{"$or": [{"ends_at": None}, {"ends_at": {"$exists": False}}, {"ends_at": {"$gt": now}}]}]}
    if cfg["categories"]:
        q["interests"] = {"$in": cfg["categories"]}
    docs = await db["feed_ads"].find(q, {"title": 1, "interests": 1, "approved_claims": 1, "cta": 1, "countries": 1}).limit(60).to_list(60)
    return [{"id": str(d["_id"]), "title": (d.get("title") or "").split("\n")[0][:120], "categories": d.get("interests") or [],
             "approved_claims": d.get("approved_claims") or [], "cta": d.get("cta")} for d in docs]


def _opening(text: str) -> str:
    return " ".join(re.findall(r"[a-z']+", text.lower())[:4])


def _grams(text: str) -> set:
    words = re.findall(r"[a-z']+", text.lower())
    return {" ".join(words[i:i + 3]) for i in range(len(words) - 2)}


async def _recent(db) -> tuple[list[str], list[set]]:
    rows = await db["caption_history"].find({}, {"opening": 1, "cta": 1, "text": 1}).sort("at", -1).limit(200).to_list(200)
    avoid, seen = [], set()
    for r in rows:
        for k in (r.get("opening"), (r.get("cta") or "").lower()):
            if k and k not in seen:
                seen.add(k)
                avoid.append(k)
    return avoid, [_grams(r.get("text") or "") for r in rows]


def _repeat_score(text: str, history: list[set]) -> float:
    g = _grams(text)
    if not g or not history:
        return 0.0
    return round(max((len(g & h) / len(g | h)) for h in history if h) if any(history) else 0.0, 2)


def _caption_ok(text: str, cfg: dict) -> bool:
    return bool(text) and len(text) <= cfg["max_length"] + 40 and not violates_policy(text) \
        and not contains_contact_info(text) and not _DEGRADING.search(text)


# ── entry point ───────────────────────────────────────────────────────

async def analyse(db, *, user_id: str, url: Optional[str] = None, photos: Optional[list[str]] = None,
                  edit: Optional[dict] = None, overrides: Optional[dict] = None, regenerate: bool = False) -> dict:
    """Full analysis of an official drop's video (url) or photos, cached per media and settings."""
    cfg = await load_settings(db)
    if not cfg["enabled"]:
        raise EngineUnavailable()
    if overrides:
        cfg = {**cfg, **{k: v for k, v in overrides.items() if k in ("tones", "objective", "emoji") and v}}
        cfg["tones"] = [t for t in cfg["tones"] if t in TONES][:3] or DEFAULTS["tones"]
    start = float((edit or {}).get("start") or 0)
    end_hint = float((edit or {}).get("end") or 0)
    photos = [p for p in (photos or []) if p][:10]
    key = hashlib.sha1(json.dumps([url, photos, start, end_hint, cfg["tones"], cfg["objective"], cfg["emoji"]]).encode()).hexdigest()
    if not regenerate:
        cached = await db["caption_analyses"].find_one({"key": key}, sort=[("created_at", -1)])
        if cached:
            return _public(cached)

    if photos:
        images, transcript = [], ""
        for i, p in enumerate(photos):
            jpg = await _frame(p, None)
            if jpg:
                images.append((float(i), jpg))
        if not images:
            raise EngineFailed("Couldn't read those photos.")
        media_line = f"Photos: {len(images)}, in the order they are posted."
    else:
        duration, _ = await probe(url)
        if not duration:
            raise EngineFailed("Couldn't read that video.")
        end = min(end_hint, duration) if end_hint > start else duration
        images, transcript = await asyncio.gather(_frames(url, start, end, cfg["frames"]), _transcript(url, start, end))
        if len(images) < 2:
            raise EngineFailed("Couldn't read enough of that video.")
        media_line = f"Video frames at seconds: {', '.join(str(t) for t, _ in images)}."

    offers = await _offers(db, cfg) if cfg["affiliate"] else []
    avoid, history = await _recent(db)
    text = _request_text(cfg, transcript, offers, avoid, media_line)
    data, usage = await _call(images, text, [o["id"] for o in offers])

    data["secondary_emotions"] = [e for e in data.get("secondary_emotions", []) if e != data.get("primary_emotion")][:2]
    status = "ready"
    captions = []
    if data.get("minor_concern"):
        status, data["offer_id"] = "needs_review", ""
    elif data.get("adult_status") == "explicit":
        status, data["offer_id"] = "explicit", ""
    else:
        offer = next((o for o in offers if o["id"] == data.get("offer_id")), None)
        for c in data.get("captions", []):
            c["text"] = c["text"].strip()
            if c["style"] == "commercial" and not offer:
                continue
            if not _caption_ok(c["text"], cfg):
                continue
            c["repeat_score"] = _repeat_score(c["text"], history)
            if c["repeat_score"] >= REPEAT_LIMIT:
                continue
            if c["style"] == "commercial":
                c["offer_id"], c["disclosure"] = offer["id"], DISCLOSURE
            captions.append(c)
        if not offer or not any(c["style"] == "commercial" for c in captions):
            data["offer_id"] = ""
        else:
            data["offer_title"] = offer["title"]
        if not captions:
            status = "empty"
    social = (data.get("social_caption") or "").strip()
    safe_for_socials = status in ("ready", "empty") and data.get("adult_status") in ("non_explicit", "suggestive")
    data["social_caption"] = social if safe_for_socials and _caption_ok(social, cfg) else ""
    data["captions"] = captions

    doc = {
        "key": key, "url": url, "photos": photos or None, "kind": "photo" if photos else "video",
        "requested_by": user_id, "status": status,
        "settings": {k: cfg[k] for k in ("tones", "objective", "emoji", "max_length", "options")},
        "analysis": data, "transcript": bool(transcript), "frames": len(images), "usage": usage,
        "created_at": datetime.now(timezone.utc),
    }
    res = await db["caption_analyses"].insert_one(doc)
    doc["_id"] = res.inserted_id
    if captions:
        now = datetime.now(timezone.utc)
        await db["caption_history"].insert_many([
            {"analysis_id": str(res.inserted_id), "text": c["text"], "opening": _opening(c["text"]),
             "cta": c.get("cta") or "", "style": c["style"], "chosen": False, "at": now} for c in captions
        ])
    return _public(doc)


def _public(doc: dict) -> dict:
    a = doc.get("analysis") or {}
    return {
        "id": str(doc["_id"]),
        "status": doc.get("status"),
        "scene": a.get("scene"),
        "uncertain": a.get("uncertain") or [],
        "adult_status": a.get("adult_status"),
        "primary_emotion": a.get("primary_emotion"),
        "secondary_emotions": a.get("secondary_emotions") or [],
        "audience_motivations": a.get("audience_motivations") or [],
        "content_category": a.get("content_category"),
        "confidence": a.get("confidence"),
        "captions": a.get("captions") or [],
        "offer_id": a.get("offer_id") or None,
        "offer_reason": a.get("offer_reason") if a.get("offer_id") else None,
        "offer_title": a.get("offer_title") if a.get("offer_id") else None,
        "social_caption": a.get("social_caption") or None,
        "cost_usd": (doc.get("usage") or {}).get("cost_usd"),
    }


async def mark_chosen(db, analysis_id: str, text: str) -> None:
    if ObjectId.is_valid(analysis_id):
        await db["caption_history"].update_one({"analysis_id": analysis_id, "text": text}, {"$set": {"chosen": True}})

