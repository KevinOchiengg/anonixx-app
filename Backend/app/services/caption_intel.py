"""AI captions for official media drops, applied automatically after posting.

When switched on, a worker (app/tasks/ai_captioner.py) takes official video and photo drops newest first,
reads each one (sampled video frames plus speech, or the post's photos), and lets the model choose the tone,
write caption options and pick the best. The chosen caption replaces the drop's caption; the old one is
kept in `caption_original` so it can be restored. A verified affiliate offer is attached when one fits.

Rules kept in code, not left to the model:
- Explicit drops keep their caption (or get one from the caption bank if they have none).
- Anyone who may be under 18: nothing is changed and the drop is flagged for review.
- Only active, non-adult offers can be matched, and the offer id must come back exactly.
- Every caption passes the content filters; near-copies of recent captions are dropped.
"""
import asyncio
import base64
import hashlib
import json
import logging
import re
from datetime import datetime, timedelta, timezone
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
MAX_TRIES = 3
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
    "auto": False,                # the switch: caption official media drops automatically
    "emoji": "light",             # none | light | lots
    "max_length": 220,
    "affiliate": True,
    "categories": [],             # offer categories it may match; empty = all
    "daily_limit": 200,           # drops per day, a cost ceiling
    "options": 4,
    "frames": 8,
}
# Overused openers: allowed now and then, never the default.
TIRED = ["things are heating up", "who's ready", "you deserve this", "be honest", "wait until you see", "it's getting hot"]
_DEGRADING = re.compile(
    r"\b(slut|whore|bitch|hoe|thot|(her|his|my|your|their) property|property of|belongs? to (him|her|me|you)|"
    r"owns? (her|him|you)|owned (her|him|you)|make (her|him)|mine now|(she|he) is mine|(she|he)'s mine|can'?t say no|"
    r"no choice|whether (she|he) likes it)\b", re.I)
REPEAT_LIMIT = 0.8


class EngineUnavailable(Exception):
    """No API key."""


class EngineFailed(Exception):
    """The media couldn't be read, or the model call failed."""


# ── settings ──────────────────────────────────────────────────────────

async def load_settings(db) -> dict:
    doc = await db["admin_settings"].find_one({"_id": SETTINGS_ID}) or {}
    return {**DEFAULTS, **{k: v for k, v in doc.items() if k in DEFAULTS}}


async def save_settings(db, patch: dict) -> dict:
    clean = {}
    for k, v in patch.items():
        if k not in DEFAULTS or v is None:
            continue
        if k == "emoji" and v not in ("none", "light", "lots"):
            continue
        if k == "max_length":
            v = max(60, min(500, int(v)))
        elif k == "daily_limit":
            v = max(0, min(2000, int(v)))
        elif k == "options":
            v = max(3, min(5, int(v)))
        elif k == "frames":
            v = max(4, min(12, int(v)))
        clean[k] = v
    await db["admin_settings"].update_one({"_id": SETTINGS_ID}, {"$set": clean}, upsert=True)
    return await load_settings(db)


# ── reading the media ─────────────────────────────────────────────────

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
- Never imply that people in the post are a couple, are intimate, or consent to anything you cannot see.
- Never use possessive, coercive or degrading language. Desire is always mutual and adult.
- If anyone might be under 18, set minor_concern to true.
- adult_status: "explicit" for nudity of genitals or sexual activity, "suggestive" for sensual or revealing but not explicit, "non_explicit" otherwise, "unclear" when you can't tell.
- Don't stereotype viewers by gender. Different people want different things: to feel attractive, appreciated, desired, cared for, adventurous, confident, relaxed, close to someone, or to try something new.

Emotions: pick one primary and up to two secondary from: {", ".join(EMOTIONS)}.

Tone: choose one to three tones that suit this post best, from: {", ".join(TONES)}. Write every caption in them.

Captions: write the number asked for. Make them differ for real: different opening hook, emotional angle, sentence shape, length and CTA. Styles:
- curiosity: stops the scroll and makes people want to keep looking.
- emotional: lets the viewer imagine being there.
- flirty: playful tension, never explicit.
- engagement: one honest question about this exact post that people will want to answer.
- commercial: only when an offer from the catalogue truly fits the post. Use only that offer's approved claims; mention no prices or discounts.
Each caption gets one CTA that fits it, or none. Don't lean on tired openers like: {"; ".join(TIRED)}.

best_index: the index of the one caption that will do best for this post on Anonixx. It is posted as the caption.

social_caption: one calm version safe for Instagram, TikTok and X: no innuendo, no links, no offer.

Write in English. Follow the emoji and length settings in the request."""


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
                },
                "required": ["summary", "people_count", "setting", "activities", "objects", "products"],
                "additionalProperties": False,
            },
            "uncertain": strs,
            "adult_status": {"type": "string", "enum": ["non_explicit", "suggestive", "explicit", "unclear"]},
            "minor_concern": {"type": "boolean"},
            "primary_emotion": {"type": "string", "enum": EMOTIONS},
            "secondary_emotions": {"type": "array", "items": {"type": "string", "enum": EMOTIONS}},
            "tones": {"type": "array", "items": {"type": "string", "enum": TONES}},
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
            "best_index": {"type": "integer"},
            "offer_id": {"type": "string", "enum": ["", *offer_ids]},
            "social_caption": s,
        },
        "required": [
            "scene", "uncertain", "adult_status", "minor_concern", "primary_emotion", "secondary_emotions",
            "tones", "captions", "best_index", "offer_id", "social_caption",
        ],
        "additionalProperties": False,
    }


def _request_text(cfg: dict, transcript: str, offers: list[dict], avoid: list[str], media_line: str) -> str:
    lines = [
        media_line,
        f"Transcript: {transcript}" if transcript else "Transcript: none.",
        f"Write {cfg['options']} captions. Emoji: {cfg['emoji']}. Each caption at most {cfg['max_length']} characters.",
    ]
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
        raise EngineUnavailable("Anthropic rejected ANTHROPIC_API_KEY") from e
    except anthropic.BadRequestError as e:
        if "credit balance" in str(e).lower():
            raise EngineUnavailable("the Anthropic account is out of credit") from e
        raise EngineFailed(f"The caption service didn't answer: {e}") from e
    except (anthropic.RateLimitError, anthropic.APIConnectionError, anthropic.APIStatusError) as e:
        raise EngineFailed(f"The caption service didn't answer: {e}") from e
    if response.stop_reason == "refusal":
        raise EngineFailed("The caption service declined this post.")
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
    docs = await db["feed_ads"].find(q, {"title": 1, "interests": 1, "approved_claims": 1}).limit(60).to_list(60)
    return [{"id": str(d["_id"]), "title": (d.get("title") or "").split("\n")[0][:120], "categories": d.get("interests") or [],
             "approved_claims": d.get("approved_claims") or []} for d in docs]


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
    scores = [len(g & h) / len(g | h) for h in history if h]
    return round(max(scores), 2) if g and scores else 0.0


def _caption_ok(text: str, cfg: dict) -> bool:
    return bool(text) and len(text) <= cfg["max_length"] + 40 and not violates_policy(text) \
        and not contains_contact_info(text) and not _DEGRADING.search(text)


def caption_text(c: dict) -> str:
    cta = (c.get("cta") or "").strip()
    return f"{c['text']}\n{cta}" if cta and cta.lower() not in c["text"].lower() else c["text"]


# ── reading one drop ──────────────────────────────────────────────────

async def analyse(db, cfg: dict, *, url: Optional[str] = None, photos: Optional[list[str]] = None,
                  edit: Optional[dict] = None, drop_id: Optional[str] = None) -> dict:
    """Reads one post and returns the checked result: status, the chosen caption, offer, and the rest."""
    start = float((edit or {}).get("start") or 0)
    end_hint = float((edit or {}).get("end") or 0)
    photos = [p for p in (photos or []) if p][:10]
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
    data, usage = await _call(images, _request_text(cfg, transcript, offers, avoid, media_line), [o["id"] for o in offers])

    data["secondary_emotions"] = [e for e in data.get("secondary_emotions", []) if e != data.get("primary_emotion")][:2]
    data["tones"] = [t for t in data.get("tones", []) if t in TONES][:3]
    offer = next((o for o in offers if o["id"] == data.get("offer_id")), None)
    status, chosen, captions = "ready", None, []
    if data.get("minor_concern"):
        status = "needs_review"
    elif data.get("adult_status") == "explicit":
        status = "explicit"
    else:
        raw = data.get("captions") or []
        best = data.get("best_index") if isinstance(data.get("best_index"), int) else 0
        for i, c in enumerate(raw):
            c["text"] = (c.get("text") or "").strip()
            if c["style"] == "commercial" and not offer:
                continue
            if not _caption_ok(c["text"], cfg) or _repeat_score(c["text"], history) >= REPEAT_LIMIT:
                continue
            c["best"] = i == best
            captions.append(c)
        chosen = next((c for c in captions if c["best"]), captions[0] if captions else None)
        if not chosen:
            status = "empty"
    if not chosen or chosen["style"] != "commercial":
        offer = None
    social = (data.get("social_caption") or "").strip()
    safe_social = status == "ready" and data.get("adult_status") in ("non_explicit", "suggestive") and _caption_ok(social, cfg)

    doc = {
        "drop_id": drop_id, "url": url, "photos": photos or None, "kind": "photo" if photos else "video",
        "status": status, "analysis": data, "captions": captions, "chosen": chosen,
        "offer_id": offer["id"] if offer else None, "social_caption": social if safe_social else None,
        "transcript": bool(transcript), "frames": len(images), "usage": usage, "created_at": datetime.now(timezone.utc),
    }
    res = await db["caption_analyses"].insert_one(doc)
    doc["_id"] = res.inserted_id
    if captions:
        now = datetime.now(timezone.utc)
        await db["caption_history"].insert_many([
            {"analysis_id": str(res.inserted_id), "text": c["text"], "opening": _opening(c["text"]),
             "cta": c.get("cta") or "", "style": c["style"], "chosen": c is chosen, "at": now} for c in captions
        ])
    return doc


# ── applying it to drops (used by app/tasks/ai_captioner.py) ──────────

def pending_query() -> dict:
    """Official photo and video drops the AI hasn't captioned yet."""
    return {
        "is_admin_drop": True, "is_active": True, "caption_ai_at": {"$exists": False},
        "caption_ai_tries": {"$not": {"$gte": MAX_TRIES}},
        "$or": [
            {"media_type": "video", "$or": [{"media_url": {"$nin": [None, ""]}}, {"media_download_url": {"$nin": [None, ""]}}]},
            {"media_type": "image", "media_url": {"$nin": [None, ""]}},
            {"images.0": {"$exists": True}},
        ],
    }


async def used_today(db) -> int:
    since = datetime.now(timezone.utc) - timedelta(days=1)
    return await db["caption_analyses"].count_documents({"created_at": {"$gte": since}})


def _media_of(drop: dict) -> tuple[Optional[str], Optional[list[str]]]:
    if drop.get("images"):
        return None, list(drop["images"])
    if drop.get("media_type") == "image":
        return None, [drop["media_url"]]
    return drop.get("media_url") or drop.get("media_download_url"), None


async def caption_drop(db, drop: dict, cfg: dict) -> str:
    """Reads one official drop and applies the result. Returns the outcome stored on the drop."""
    from app.utils.auto_caption import _topics, fill as bank_fill
    now = datetime.now(timezone.utc)
    url, photos = _media_of(drop)
    try:
        doc = await analyse(db, cfg, url=url, photos=photos, edit=drop.get("video_edit"), drop_id=str(drop["_id"]))
    except EngineFailed as e:
        log.warning("AI caption failed for %s: %s", drop["_id"], e)
        tries = int(drop.get("caption_ai_tries") or 0) + 1
        done = {"caption_ai_tries": tries, **({"caption_ai_at": now, "caption_ai_status": "failed"} if tries >= MAX_TRIES else {})}
        await db["drops"].update_one({"_id": drop["_id"]}, {"$set": done})
        return "failed"

    status = doc["status"]
    if status != "ready":
        if status == "explicit" and not (drop.get("confession") or "").strip():
            await bank_fill(db, drop)
        await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {"caption_ai_at": now, "caption_ai_status": status}})
        return status

    a, c = doc["analysis"], doc["chosen"]
    text = caption_text(c)[:900]
    update = {
        "confession": text,
        "topics": _topics(text, drop), "topics_auto": True,
        "caption_ai_at": now, "caption_ai_status": "captioned",
        "caption_meta": {
            "ai": True, "auto": True, "analysis_id": str(doc["_id"]), "style": c["style"], "emotion": a.get("primary_emotion"),
            "tones": a.get("tones"), "hook_type": c.get("hook_type"), "cta_type": c.get("cta_type"), "objective": c.get("objective"),
        },
    }
    if "caption_original" not in drop:
        update["caption_original"] = drop.get("confession") or ""
    if doc["offer_id"]:
        update["offer_id"] = doc["offer_id"]
    if doc["social_caption"]:
        update["social_caption"] = doc["social_caption"]
    await db["drops"].update_one({"_id": drop["_id"]}, {"$set": update})
    await db["publisher_queue"].update_many(
        {"drop_id": str(drop["_id"]), "status": {"$in": ["queued", "failed"]}},
        {"$set": {"confession": doc["social_caption"] or text}},
    )
    return "captioned"


async def restore(db, drop_id: str) -> bool:
    """Puts back the caption a drop had before the AI, and stops the AI touching it again."""
    if not ObjectId.is_valid(drop_id):
        return False
    drop = await db["drops"].find_one({"_id": ObjectId(drop_id), "caption_original": {"$exists": True}})
    if not drop:
        return False
    await db["drops"].update_one({"_id": drop["_id"]}, {
        "$set": {"confession": drop["caption_original"], "caption_ai_status": "restored"},
        "$unset": {"caption_meta": "", "offer_id": "", "social_caption": ""},
    })
    return True
