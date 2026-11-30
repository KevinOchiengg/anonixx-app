"""Saveable copies of video drops: an MP4 with the Anonixx mark at the bottom right,
made once per video with ffmpeg and kept in R2."""
import asyncio
import hashlib
import logging
import os
import re
import tempfile
from pathlib import Path

from app.utils import r2_storage
from app.utils.audio_extract import ExtractError, _ffmpeg

log = logging.getLogger(__name__)

MARK = Path(__file__).resolve().parent.parent / "assets" / "watermark.png"
MAX_SECONDS = 600
TIMEOUT = 900

LONG_SIDE = 1280
VERSION = 2          # bump when the mark changes, so saved copies are made again
_SIZE = re.compile(r"Video:.*?(\d{2,5})x(\d{2,5})")
_TURNED = re.compile(r"rotation of -?(90|270)|rotate\s*:\s*(90|270)")

_busy = asyncio.Semaphore(1)          # one encode at a time keeps the server responsive
_jobs: dict[str, asyncio.Future] = {}


class WatermarkError(Exception):
    pass


async def _size(exe: str, src: str) -> tuple[int, int]:
    proc = await asyncio.create_subprocess_exec(
        exe, "-hide_banner", "-nostdin", "-i", src,
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, err = await asyncio.wait_for(proc.communicate(), 60)
    except asyncio.TimeoutError:
        proc.kill()
        raise WatermarkError("Couldn't reach this video. Try again later.")
    info = err.decode("utf-8", "ignore")
    m = _SIZE.search(info)
    if not m:
        raise WatermarkError("Couldn't read this video.")
    w, h = int(m.group(1)), int(m.group(2))
    # Phone videos often store landscape frames plus a turn; ffmpeg applies the turn.
    return (h, w) if _TURNED.search(info) else (w, h)


async def _render(src: str, out: str) -> None:
    try:
        exe = _ffmpeg()
    except ExtractError as e:
        raise WatermarkError("Downloads aren't available right now.") from e
    w, h = await _size(exe, src)
    # Long side capped at LONG_SIDE; the mark is 20% of the width, soft gray at 65%, bottom right but
    # above the play bar that phone galleries draw over the bottom of a video.
    scale = min(1.0, LONG_SIDE / max(w, h))
    vw, vh = int(w * scale) // 2 * 2, int(h * scale) // 2 * 2
    mw, pad = int(vw * 0.20), int(vw * 0.04)
    graph = (
        f"[0:v]scale={vw}:{vh},setsar=1[v];"
        f"[1:v]scale={mw}:-1,format=rgba,colorchannelmixer=aa=0.65[m];"
        f"[v][m]overlay=x=W-w-{pad}:y=H-h-{int(vh * 0.12)},format=yuv420p[out]"
    )
    proc = await asyncio.create_subprocess_exec(
        exe, "-hide_banner", "-nostdin", "-y",
        "-i", src, "-i", str(MARK),
        "-filter_complex", graph, "-map", "[out]", "-map", "0:a?",
        "-t", str(MAX_SECONDS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out,
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, err = await asyncio.wait_for(proc.communicate(), TIMEOUT)
    except asyncio.TimeoutError:
        proc.kill()
        raise WatermarkError("This video took too long to prepare. Try again later.")
    if proc.returncode != 0:
        log.warning("watermark: ffmpeg failed for %s: %s", src, err.decode("utf-8", "ignore")[-600:])
        raise WatermarkError("Couldn't prepare this video. Try again later.")


async def _make(drop_id: str, src: str) -> str:
    fd, out = tempfile.mkstemp(suffix=".mp4")
    os.close(fd)
    try:
        async with _busy:
            await _render(src, out)
        key = f"anonixx/downloads/{drop_id}-{hashlib.sha1(src.encode()).hexdigest()[:8]}-v{VERSION}.mp4"
        return await asyncio.to_thread(
            r2_storage.upload_file_at, key, out, "video/mp4", f"anonixx-{drop_id[-6:]}.mp4",
        )
    finally:
        try:
            os.remove(out)
        except OSError:
            pass


async def saveable_copy(drop_id: str, src: str) -> str:
    """URL of the watermarked MP4. Taps on the same drop while it's being made share one job."""
    key = f"{drop_id}:{src}"
    job = _jobs.get(key)
    if job is None:
        job = asyncio.ensure_future(_make(drop_id, src))
        _jobs[key] = job
        job.add_done_callback(lambda _: _jobs.pop(key, None))
    return await asyncio.shield(job)
