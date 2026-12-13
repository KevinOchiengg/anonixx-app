"""Measures how loud each voice drop is, every STEP seconds, so the feed's audio wall can light up with
the real voice. Stored once per drop as `audio_envelope`: one base-36 character (0-z) per step."""
import array
import asyncio
import logging
import math

from app.utils.audio_extract import _ffmpeg

log = logging.getLogger(__name__)

STEP = 0.1
RATE = 8000
MAX_SECONDS = 300
TIMEOUT = 120
IDLE_SLEEP = 180
BETWEEN = 3
STARTUP_DELAY = 90
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"

_task: asyncio.Task | None = None


async def _pcm(url: str) -> bytes:
    proc = await asyncio.create_subprocess_exec(
        _ffmpeg(), "-hide_banner", "-nostdin", "-threads", "1", "-i", url, "-t", str(MAX_SECONDS),
        "-vn", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-",
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), TIMEOUT)
    except asyncio.TimeoutError:
        proc.kill()
        return b""
    return out if proc.returncode == 0 else b""


def envelope(pcm: bytes) -> str:
    samples = array.array("h")
    samples.frombytes(pcm[: len(pcm) - len(pcm) % 2])
    size = int(RATE * STEP)
    levels = []
    for i in range(0, len(samples) - size + 1, size):
        chunk = samples[i:i + size]
        levels.append(math.sqrt(sum(s * s for s in chunk) / size))
    if not levels:
        return ""
    top = sorted(levels)[int(len(levels) * 0.95)] or 1.0
    last = len(DIGITS) - 1
    return "".join(DIGITS[min(last, round(last * math.sqrt(min(1.0, v / top))))] for v in levels)


async def _loop():
    from app.database import get_database
    await asyncio.sleep(STARTUP_DELAY)
    db = await get_database()
    while True:
        try:
            drop = await db["drops"].find_one(
                {"media_type": "voice", "media_url": {"$nin": [None, ""]}, "audio_envelope": {"$exists": False}},
                {"media_url": 1}, sort=[("created_at", -1)],
            )
            if not drop:
                await asyncio.sleep(IDLE_SLEEP)
                continue
            env = envelope(await _pcm(drop["media_url"]))
            await db["drops"].update_many({"media_url": drop["media_url"]}, {"$set": {"audio_envelope": env}})
            await asyncio.sleep(BETWEEN)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Voice envelope loop error: %s", exc)
            await asyncio.sleep(300)


async def start():
    global _task
    if _task is None:
        _task = asyncio.create_task(_loop())


async def stop():
    global _task
    if _task:
        _task.cancel()
        _task = None
