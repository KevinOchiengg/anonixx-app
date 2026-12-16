"""When AI captions are on, captions official photo and video drops a few at a time, newest first, until
the backlog is done, then keeps up with new posts. Stops for the day at the daily limit."""
import asyncio
import logging

from app.config import settings
from app.services import caption_intel as engine

log = logging.getLogger(__name__)

CHECK_EVERY = 120
KEY_REJECTED_PAUSE = 6 * 3600
BATCH = 3
STARTUP_DELAY = 240   # after the video job's start, so the two don't start ffmpeg together

_task: asyncio.Task | None = None


async def _loop():
    from app.database import get_database
    await asyncio.sleep(STARTUP_DELAY)
    db = await get_database()
    while True:
        try:
            cfg = await engine.load_settings(db)
            if cfg["auto"] and settings.ANTHROPIC_API_KEY:
                room = min(BATCH, cfg["daily_limit"] - await engine.used_today(db))
                if room > 0:
                    drops = await db["drops"].find(engine.pending_query()).sort("created_at", -1).limit(room).to_list(room)
                    for d in drops:
                        outcome = await engine.caption_drop(db, d, cfg)
                        log.info("AI caption %s: %s", d["_id"], outcome)
        except asyncio.CancelledError:
            raise
        except engine.EngineUnavailable as e:
            log.warning("AI captions paused for 6 hours: %s.", e or "the Anthropic key is missing")
            await asyncio.sleep(KEY_REJECTED_PAUSE)
            continue
        except Exception as e:
            log.warning("AI captioner failed: %r", e)
        await asyncio.sleep(CHECK_EVERY)


async def start():
    global _task
    if _task is None:
        _task = asyncio.create_task(_loop())


async def stop():
    global _task
    if _task:
        _task.cancel()
        _task = None
