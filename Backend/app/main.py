import asyncio
import logging
import time
import socketio
from bson import ObjectId
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse
from contextlib import asynccontextmanager
from app.config import settings
from app.database import connect_to_mongo, close_mongo_connection
from app.sio import sio
import app.websockets.events  # noqa: F401 — registers all @sio.event handlers
from app.api.v1 import geo_pricing
from app.api.v1 import drops, rewards, referrals, guided
from app.api.v1 import admin
from app.api.v1 import media_review as media_review_api
from app.api.v1 import captions
from app.api.v1 import publisher
from app.api.v1 import chat_profile
from app.api.v1 import ads
from app.api.v1 import ad_manager
from app.api.v1 import caption_ai
from app.api.v1 import sounds
from app.api.v1 import studio
from app.api.v1 import drop_calls
from app.api.v1 import unlock_requests
from app.api.v1 import deception_reports
from app.api.v1 import support
from app.api.v1 import whatsapp
from app.api.v1 import public
from app.api.v1 import notifications
from app.api.v1 import lives
from app.api.v1 import visits
from app.api.v1 import admin_insights, agent_hub, control_room, discover
from app.tasks import admin_monitor
from app.api.v1 import (
    auth,
    coins,
    upload,
    users,
    impact,
    connect,
    premium,
)
from app.tasks.publisher_worker import publisher_worker
from app.tasks.drop_cleanup import drop_cleanup_worker
from app.tasks import scheduled_publisher
from app.tasks import auto_captioner
from app.tasks import ai_captioner
from app.tasks import search_worker
from app.tasks import video_compressor
from app.tasks import voice_envelope
from app.api.v1 import search as search_api
from app.utils import geoip


async def _ensure_indexes():
    """Create performance-critical indexes if they don't already exist."""
    from app.database import get_database
    import logging
    log = logging.getLogger(__name__)
    try:
        db = await get_database()
        await db["drops"].create_index([("created_at", -1)],       background=True)
        await db["drops"].create_index([("likes_count", -1)],      background=True)
        await db["saved_drops"].create_index(
            [("user_id", 1), ("drop_id", 1)], unique=True, background=True
        )
        await db["drop_threads"].create_index([("drop_id", 1)],    background=True)
        await db["drop_poll_votes"].create_index([("drop_id", 1), ("user_id", 1)], background=True)
        await db["lives"].create_index([("status", 1), ("starts_at", 1)], background=True)
        await db["lives"].create_index([("host_id", 1), ("created_at", -1)], background=True)
        await db["live_members"].create_index([("live_id", 1), ("user_id", 1)], unique=True, background=True)
        await db["live_previews"].create_index([("live_id", 1), ("user_id", 1)], unique=True, background=True)
        await db["live_presence"].create_index([("live_id", 1), ("user_id", 1)], unique=True, background=True)
        await db["live_presence"].create_index("seen_at", expireAfterSeconds=3600, background=True)
        await db["live_messages"].create_index([("live_id", 1), ("_id", 1)], background=True)
        await db["live_earnings"].create_index([("host_id", 1), ("week", 1), ("paid_out", 1)], background=True)
        await db["live_earnings"].create_index([("live_id", 1), ("kind", 1)], background=True)
        await db["live_follows"].create_index([("host_id", 1), ("user_id", 1)], unique=True, background=True)
        await db["live_reminders"].create_index([("live_id", 1), ("user_id", 1)], unique=True, background=True)
        await db["live_payout_profiles"].create_index("user_id", unique=True, background=True)
        await db["drop_views"].create_index(
            [("drop_id", 1), ("user_id", 1)], unique=True, background=True
        )
        # One viewer's views, newest first (what they've already seen).
        await db["drop_views"].create_index([("user_id", 1), ("viewed_at", -1)], background=True)
        await db["drop_views"].create_index([("viewed_at", -1)], background=True)
        from app.utils.ranker import ensure_indexes as ranker_indexes
        await ranker_indexes(db)
        from app.utils.sound_match import ensure_indexes as sound_match_indexes
        await sound_match_indexes(db)
        from app.api.v1.studio import ensure_indexes as studio_indexes
        await studio_indexes(db)
        await db["drop_reactions"].create_index([("reactor_id", 1), ("updated_at", -1)], background=True)
        await db["drops"].create_index([("liked_by", 1)], background=True)
        await db["drop_messages"].create_index(
            [("connection_id", 1), ("created_at", -1)], background=True
        )
        await db["publisher_queue"].create_index(
            [("status", 1), ("submitted_at", 1)], background=True
        )
        await db["social_links"].create_index([("entry_id", 1)], background=True)
        await db["deception_reports"].create_index(
            [("connection_id", 1), ("reporter_id", 1)], unique=True, background=True
        )
        await db["deception_reports"].create_index(
            [("status", 1), ("created_at", -1)], background=True
        )
        await db["coin_purchases"].create_index(
            [("iap_transaction_id", 1)],
            unique=True,
            partialFilterExpression={"iap_transaction_id": {"$exists": True}},
            background=True,
        )
        await db["drop_unlock_requests"].create_index(
            [("target_type", 1), ("target_id", 1), ("requester_id", 1)],
            unique=True,
            partialFilterExpression={"status": "pending"},
            background=True,
        )
        await db["drop_unlock_requests"].create_index(
            [("owner_id", 1), ("status", 1), ("created_at", 1)], background=True
        )
        await db["drop_unlock_requests"].create_index(
            [("target_type", 1), ("target_id", 1), ("status", 1)], background=True
        )
        await db["signup_fingerprints"].create_index([("device_hash", 1), ("created_at", 1)], background=True)
        await db["signup_fingerprints"].create_index([("ip_hash", 1), ("created_at", 1)], background=True)
        # Auto-expire after 90 days — matches auth.py's DEVICE_LOOKBACK_DAYS,
        # the longest window anything here is ever queried against.
        await db["signup_fingerprints"].create_index(
            [("created_at", 1)], expireAfterSeconds=90 * 24 * 3600, background=True
        )
        await visits.ensure_indexes(db)
        # Hookups are never hidden or veiled (older ones were marked mature for being hookups).
        await db["drops"].update_many(
            {"kind": "hookup", "media_review": {"$nin": ["pending", "adult"]}, "$or": [{"sensitivity": "mature"}, {"blur": True}]},
            {"$set": {"sensitivity": "general", "blur": False}},
        )
        # Member photos and videos stay hidden from guests until an admin checks them.
        await media_review_api.ensure_indexes(db)
        held = await media_review_api.hold_existing(db)
        if held:
            log.info("Held %d member photos/videos for review", held)
        from app.utils import activity
        await activity.ensure_indexes(db)
        await control_room.ensure_indexes(db)
        await db["drop_threads"].create_index([("user_id", 1), ("drop_id", 1), ("created_at", -1)], background=True)
        asyncio.create_task(drops.remove_duplicate_comments(db))   # one-off, in the background
        await db["user_activity_days"].create_index([("user_id", 1), ("day", 1)], background=True)
        await db["user_activity_days"].create_index([("day", 1)], background=True)
        await db["admin_audit"].create_index([("created_at", -1)], background=True)
        await db["admin_audit"].create_index([("target_id", 1), ("created_at", -1)], background=True)
        await db["admin_alerts"].create_index([("type", 1), ("created_at", -1)], background=True)
        await db["signup_fingerprints"].create_index([("user_id", 1)], background=True)
        await db["user_devices"].create_index([("user_id", 1), ("device_hash", 1)], unique=True, background=True)
        await db["user_devices"].create_index([("device_hash", 1)], background=True)
        await db["drops"].create_index([("moderation_status", 1), ("risk_score", -1)], background=True)
        # Discover: Near (fresh Link Ups by place) and Stories (by kind, newest first).
        await db["drops"].create_index([("kind", 1), ("live_until", 1), ("created_at", -1)], background=True)
        await db["drops"].create_index(
            [("location_detail.country", 1), ("location_detail.county", 1), ("kind", 1), ("created_at", -1)], background=True,
        )
        await db["drops"].create_index([("sender_id", 1), ("created_at", -1)], background=True)
        await db["drops"].create_index([("topics", 1), ("created_at", -1)], background=True)
        await db["drop_unlock_requests"].create_index([("owner_id", 1), ("created_at", -1)], background=True)
        await db["discover_impressions"].create_index([("at", 1)], expireAfterSeconds=35 * 86400, background=True)
        await db["discover_impressions"].create_index([("day", 1)], background=True)
        await db["discover_stats"].create_index([("at", 1)], expireAfterSeconds=180 * 86400, background=True)
        await db["users"].create_index([("blocked_user_ids", 1)], background=True)
        # One account per email (checked live: no duplicates existed when this was added).
        try:
            await db["users"].create_index([("email", 1)], unique=True, background=True)
        except Exception as exc:   # e.g. duplicates appeared: report, don't skip the rest
            print(f"⚠️ users.email unique index not created: {exc}")
        await db["chat_profiles"].create_index([("listing", 1), ("updated_at", -1)], background=True)
        log.info("MongoDB indexes verified.")
    except Exception as exc:
        log.warning("Index creation skipped: %s", exc)


async def _ensure_search_indexes():
    """Search: one weighted text index over drops, plus event and cache housekeeping."""
    from app.database import get_database
    from app.utils.search_engine import seed_synonyms
    import logging
    log = logging.getLogger(__name__)
    db = await get_database()
    try:
        await db["drops"].create_index(
            [("confession", "text"), ("topics", "text"), ("mood_tag", "text"), ("theme", "text"),
             ("intent", "text"), ("kind", "text"), ("tags", "text"), ("poll.question", "text"),
             ("sound.title", "text"), ("transcript", "text"), ("auto_tags", "text"), ("comment_text", "text"),
             ("video_edit.overlays.text", "text")],
            name="drops_search", default_language="english", language_override="search_lang",
            weights={"topics": 8, "mood_tag": 8, "theme": 8, "intent": 8, "kind": 6, "confession": 5,
                     "tags": 5, "poll.question": 5, "video_edit.overlays.text": 4, "sound.title": 3,
                     "transcript": 2, "auto_tags": 2, "comment_text": 1},
            background=True,
        )
    except Exception as exc:
        log.warning("Search text index skipped: %s", exc)
    try:
        await db["search_events"].create_index("at", expireAfterSeconds=180 * 86400, background=True)
        await db["search_events"].create_index([("type", 1), ("q", 1), ("at", -1)], background=True)
        await db["search_events"].create_index([("query_id", 1)], background=True)
        await db["search_affinity"].create_index([("q", 1), ("score", -1)], background=True)
        await db["search_parse_cache"].create_index("at", expireAfterSeconds=30 * 86400, background=True)
        await db["search_flags"].create_index([("reviewed", 1), ("created_at", -1)], background=True)
        await db["saved_searches"].create_index([("user_id", 1), ("created_at", -1)], background=True)
        await db["saved_searches"].create_index([("checked_at", 1)], background=True)
        await db["drops"].create_index([("autotag_at", 1)], sparse=True, background=True)
        await seed_synonyms(db)
    except Exception as exc:
        log.warning("Search indexes skipped: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_to_mongo()
    await _ensure_indexes()
    await publisher_worker.start()          # start social publishing worker
    await drop_cleanup_worker.start()       # delete drops past their post-unlock grace
    await scheduled_publisher.start()       # publish admin drops scheduled for later
    await admin_monitor.start()             # alerts, morning digest, risk scores for flagged posts
    await auto_captioner.start()            # caption official media drops from the caption bank
    await ai_captioner.start()              # when on: AI captions official photo and video drops
    await _ensure_search_indexes()
    try:
        from app.api.v1 import ads as ads_api
        from app.database import get_database
        await ads_api.ensure_indexes(await get_database())
        await ad_manager.ensure_indexes(await get_database())
        await caption_ai.ensure_indexes(await get_database())
    except Exception as exc:
        logging.getLogger(__name__).warning("Ad indexes skipped: %s", exc)
    await search_worker.start()             # search learning, auto-tags, saved-search alerts
    await video_compressor.start()          # shrink heavy video drops already on R2, one at a time
    await voice_envelope.start()            # loudness over time for voice drops (the feed's audio wall)
    geoip.start_loading()                   # local IP->country database for payment pricing (background)
    yield
    await video_compressor.stop()
    await voice_envelope.stop()
    await scheduled_publisher.stop()
    await auto_captioner.stop()
    await ai_captioner.stop()
    await admin_monitor.stop()
    await drop_cleanup_worker.stop()        # clean shutdown
    await publisher_worker.stop()
    await close_mongo_connection()


# Search text never reaches the server logs: the access log keeps the path of
# Discover and search requests but drops their query strings (q=, places, filters).
_PRIVATE_QUERY_PATHS = ("/discover/", "/drops/search")


class _RedactSearchQueries(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) >= 3 and isinstance(args[2], str) and "?" in args[2]                 and any(p in args[2] for p in _PRIVATE_QUERY_PATHS):
            record.args = args[:2] + (args[2].split("?", 1)[0] + "?[redacted]",) + args[3:]
        return True


logging.getLogger("uvicorn.access").addFilter(_RedactSearchQueries())

app = FastAPI(
    title=settings.APP_NAME,
    version="2.0.0",
    lifespan=lifespan,
    redirect_slashes=False,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # the browser's tus uploader reads these from POST /upload/stream/tus
    expose_headers=["Location", "X-Stream-Uid", "Tus-Resumable", "Server-Timing"],
)
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=6)


@app.middleware("http")
async def server_timing(request, call_next):
    """How long the server spent on each request (Server-Timing: app;dur=ms), so slow
    endpoints show up in the browser's network tab and in curl."""
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - started) * 1000:.0f}"
    return response


@app.get("/health")
async def health_check():
    return {"status": "healthy", "app": settings.APP_NAME}


@app.get("/")
async def root():
    return {
        "message": "Welcome to Anonixx — a space that heals, not hurts.",
        "docs": "/docs",
    }


PLAY_STORE_URL = f"https://play.google.com/store/apps/details?id={settings.GOOGLE_PLAY_PACKAGE_NAME}"
APP_STORE_URL  = "https://apps.apple.com/app/anonixx"


@app.get("/drop/{drop_id}", response_class=HTMLResponse)
async def drop_landing(drop_id: str):
    """Public landing page for one drop (shared on socials): opens the app if installed, else
    the store. Shows only a teaser, never the full confession."""
    import html as _html
    from app.database import get_database
    from app.services.card_generator import _tease

    title, teaser, image = "Anonixx", "someone dropped a confession — see it in the app.", None
    try:
        db = await get_database()
        drop = await db["drops"].find_one({"_id": ObjectId(drop_id)})
        if drop and drop.get("moderation_status") == "visible" and drop.get("sensitivity") != "mature":
            title  = "Someone confessed something on Anonixx"
            teaser = _tease(drop.get("confession") or "") or teaser
            image  = drop.get("card_image_url")
    except Exception:
        pass  # invalid id or db hiccup — fall through to the generic landing page

    # Escape before interpolating into the page — confession text is
    # arbitrary user input and this route is public.
    title  = _html.escape(title)
    teaser = _html.escape(teaser)
    image  = _html.escape(image) if image else None

    scheme_url = f"anonixx://drop/{_html.escape(drop_id)}"
    image_tag  = f'<meta property="og:image" content="{image}">' if image else ""

    html = f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>{title}</title>
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{teaser}">
  {image_tag}
  <script>
    setTimeout(function () {{ window.location.href = "{scheme_url}"; }}, 50);
  </script>
  <style>
    body {{ background:#0a0308; color:#f6e6ec; font-family:-apple-system,sans-serif;
            display:flex; flex-direction:column; align-items:center; justify-content:center;
            min-height:100vh; margin:0; text-align:center; padding:24px; }}
    p {{ opacity:.75; max-width:320px; }}
    a {{ display:block; margin-top:16px; padding:14px 28px; border-radius:999px;
         background:#e11d48; color:#fff; text-decoration:none; font-weight:600; }}
  </style>
</head>
<body>
  <h2>{title}</h2>
  <p>{teaser}</p>
  <a href="{scheme_url}">Open in Anonixx</a>
  <a href="{PLAY_STORE_URL}" style="background:transparent;border:1px solid #444;">Get it on Google Play</a>
  <a href="{APP_STORE_URL}" style="background:transparent;border:1px solid #444;">Get it on the App Store</a>
</body>
</html>"""
    return HTMLResponse(html)


app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(coins.router, prefix=settings.API_V1_PREFIX)
app.include_router(premium.router, prefix=settings.API_V1_PREFIX)
app.include_router(upload.router, prefix=settings.API_V1_PREFIX)
app.include_router(users.router, prefix=settings.API_V1_PREFIX)
app.include_router(impact.router, prefix=settings.API_V1_PREFIX)
app.include_router(connect.router, prefix=settings.API_V1_PREFIX)
app.include_router(geo_pricing.router,   prefix=settings.API_V1_PREFIX)
app.include_router(drops.router, prefix=settings.API_V1_PREFIX)
app.include_router(guided.router, prefix=settings.API_V1_PREFIX)
app.include_router(rewards.router, prefix=settings.API_V1_PREFIX)
app.include_router(referrals.router, prefix=settings.API_V1_PREFIX)
app.include_router(admin.router,      prefix=settings.API_V1_PREFIX)
app.include_router(publisher.router,  prefix=settings.API_V1_PREFIX)
app.include_router(chat_profile.router, prefix=settings.API_V1_PREFIX)
app.include_router(ads.router,          prefix=settings.API_V1_PREFIX)
app.include_router(ad_manager.router,   prefix=settings.API_V1_PREFIX)
app.include_router(caption_ai.router,   prefix=settings.API_V1_PREFIX)
app.include_router(sounds.router,       prefix=settings.API_V1_PREFIX)
app.include_router(studio.router,       prefix=settings.API_V1_PREFIX)
app.include_router(drop_calls.router,   prefix=settings.API_V1_PREFIX)
app.include_router(unlock_requests.router, prefix=settings.API_V1_PREFIX)
app.include_router(deception_reports.router, prefix=settings.API_V1_PREFIX)
app.include_router(support.router, prefix=settings.API_V1_PREFIX)
app.include_router(whatsapp.router, prefix=settings.API_V1_PREFIX)
app.include_router(public.router, prefix=settings.API_V1_PREFIX)
app.include_router(notifications.router, prefix=settings.API_V1_PREFIX)
app.include_router(visits.router, prefix=settings.API_V1_PREFIX)
app.include_router(admin_insights.router, prefix=settings.API_V1_PREFIX)
app.include_router(agent_hub.router, prefix=settings.API_V1_PREFIX)
app.include_router(control_room.router, prefix=settings.API_V1_PREFIX)
app.include_router(discover.router, prefix=settings.API_V1_PREFIX)
app.include_router(lives.router, prefix=settings.API_V1_PREFIX)
app.include_router(lives.admin_router, prefix=settings.API_V1_PREFIX)
app.include_router(captions.router, prefix=settings.API_V1_PREFIX)
app.include_router(search_api.router, prefix=settings.API_V1_PREFIX)
app.include_router(media_review_api.router, prefix=settings.API_V1_PREFIX)

# Socket.IO wraps the API, so `uvicorn app.main:app` serves both.
api = app
app = socketio.ASGIApp(sio, other_asgi_app=api)
socket_app = app
