"""Re-encodes heavy video drops already on R2: 1080p max, H.264 ~4 Mbps, AAC sound, fast start.

One video at a time, one ffmpeg thread. The smaller copy goes under a new key and the drop points to
it; the original stays in R2 (`video_original_url`) so any drop can be rolled back. Videos already
within the target, and files that would not shrink by at least 10%, are left as they are. New
uploads are compressed on the device first, so this mostly catches older drops and older apps."""
import asyncio
import logging
import os
import re
import tempfile
from datetime import datetime, timezone

import httpx

from app.config import settings
from app.utils import r2_storage
from app.utils.audio_extract import _ffmpeg

log = logging.getLogger(__name__)

MAX_EDGE = 1920
SKIP_BELOW_BITRATE = 5_000_000
MAX_BYTES = 500 * 1024 * 1024
ENCODE_TIMEOUT = 1800
IDLE_SLEEP = 3600
BETWEEN = 20

_DURATION = re.compile(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)")
_SIZE = re.compile(r"Video: .*?(\d{2,5})x(\d{2,5})")
_SCALE = f"scale='if(gt(iw,ih),min({MAX_EDGE},iw),-2)':'if(gt(iw,ih),-2,min({MAX_EDGE},ih))'"

_task: asyncio.Task | None = None


async def _run(*args: str, timeout: int) -> tuple[int, str]:
    proc = await asyncio.create_subprocess_exec(
        _ffmpeg(), "-hide_banner", "-nostdin", *args,
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, err = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        return -1, "timeout"
    return proc.returncode, err.decode("utf-8", "ignore")


async def _probe(path: str) -> tuple[float, int]:
    """(duration in seconds, longest edge in pixels); zeros when unreadable."""
    _, out = await _run("-i", path, timeout=60)
    d, s = _DURATION.search(out), _SIZE.search(out)
    seconds = int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]) if d else 0.0
    return seconds, max(int(s[1]), int(s[2])) if s else 0


async def _download(url: str, path: str) -> bool:
    async with httpx.AsyncClient(timeout=120, follow_redirects=True) as client:
        async with client.stream("GET", url) as res:
            if res.status_code != 200:
                return False
            size = 0
            with open(path, "wb") as f:
                async for chunk in res.aiter_bytes(1 << 20):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        return False
                    f.write(chunk)
    return True


async def _compress_one(db, url: str) -> str:
    """Returns the outcome: 'compressed', 'kept' or 'failed'."""
    src_fd, src = tempfile.mkstemp(suffix=".video")
    out_fd, out = tempfile.mkstemp(suffix=".mp4")
    os.close(src_fd)
    os.close(out_fd)
    try:
        # Header and length first, straight from the URL: most videos are already light.
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
            size = int((await client.head(url)).headers.get("content-length") or 0)
        seconds, edge = await _probe(url)
        if not seconds or not edge or not size:
            return "failed"
        if edge <= MAX_EDGE and size * 8 / seconds <= SKIP_BELOW_BITRATE:
            return "kept"
        if not await _download(url, src):
            return "failed"
        code, _ = await _run(
            "-y", "-threads", "1", "-i", src, "-map", "0:v:0", "-map", "0:a:0?",
            "-vf", _SCALE, "-c:v", "libx264", "-preset", "fast", "-crf", "22",
            "-maxrate", "4M", "-bufsize", "8M", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out,
            timeout=ENCODE_TIMEOUT,
        )
        new_size = os.path.getsize(out)
        if code != 0 or new_size < 1024:
            return "failed"
        if new_size >= size * 0.9:
            return "kept"
        new_url = await asyncio.to_thread(r2_storage.upload_path, out, "video", "video/mp4")
        await db["drops"].update_many(
            {"media_url": url},
            {"$set": {"media_url": new_url, "video_original_url": url, "video_compressed": "compressed",
                      "video_compressed_at": datetime.now(timezone.utc)}},
        )
        log.info("Video compressed: %s -> %s (%d -> %d bytes)", url, new_url, size, new_size)
        return "compressed"
    except Exception as exc:
        log.warning("Video compression failed for %s: %s", url, exc)
        return "failed"
    finally:
        for p in (src, out):
            try:
                os.remove(p)
            except OSError:
                pass


async def _loop():
    from app.database import get_database
    db = await get_database()
    prefix = (settings.R2_PUBLIC_URL or "").rstrip("/") + "/"
    while True:
        try:
            if not r2_storage.is_configured():
                await asyncio.sleep(IDLE_SLEEP)
                continue
            drop = await db["drops"].find_one(
                {"media_type": "video", "media_url": {"$regex": f"^{re.escape(prefix)}"},
                 "video_compressed": {"$exists": False}, "is_active": True},
                {"media_url": 1}, sort=[("created_at", -1)],
            )
            if not drop:
                await asyncio.sleep(IDLE_SLEEP)
                continue
            url = drop["media_url"]
            outcome = await _compress_one(db, url)
            if outcome != "compressed":
                await db["drops"].update_many({"media_url": url}, {"$set": {"video_compressed": outcome}})
            await asyncio.sleep(BETWEEN)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Video compressor loop error: %s", exc)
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
