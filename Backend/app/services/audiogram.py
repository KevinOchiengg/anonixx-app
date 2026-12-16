"""Share video ("audiogram") for a voice drop, laid out at 1080x1920 and saved at 720x1280: the doodle wall, a moving wave in the wave's colours, the
caption's first line and the Anonixx wordmark, with the drop's sound. Made once per drop, kept on R2."""
import asyncio
import logging
import os
import re
import shutil
import tempfile
import textwrap
from pathlib import Path
from typing import Optional

from bson import ObjectId

from app.utils import r2_storage
from app.utils.audio_extract import _ffmpeg, heavy_slot

log = logging.getLogger(__name__)

ASSETS = Path(__file__).resolve().parent.parent / "assets"
MAX_SECONDS = 60
TIMEOUT = 480
FPS = 20
OUT_SIZE = "720:1280"
MAX_TRIES = 2

_jobs: dict[str, asyncio.Task] = {}
_EMOJI = re.compile("[\U00010000-\U0010ffff☀-➿️‍]")


def _esc(path: Path | str) -> str:
    """A path inside an ffmpeg filter option: forward slashes, escaped colons."""
    return str(path).replace("\\", "/").replace(":", "\\:")


def _caption(text: Optional[str]) -> str:
    first = next((line.strip() for line in (text or "").splitlines() if line.strip()), "")
    first = re.sub(r"\s+", " ", _EMOJI.sub("", first)).strip()
    lines = textwrap.wrap(first, 24)[:3]
    if len(textwrap.wrap(first, 24)) > 3:
        lines[-1] = lines[-1].rstrip(".,;: ") + "…"
    return "\n".join(lines)


def _background(drop_id: str) -> Path:
    n = sum(ord(c) for c in drop_id) % 4
    return ASSETS / "audiogram" / f"bg{n}.png"


async def _render(drop: dict, out: str, work: str) -> bool:
    caption = _caption(drop.get("confession"))
    cap_file = os.path.join(work, "caption.txt")
    with open(cap_file, "w", encoding="utf-8", newline="\n") as f:
        f.write(caption)
    bold = _esc(ASSETS / "fonts" / "DMSans_700Bold.ttf")
    serif = _esc(ASSETS / "fonts" / "Fraunces_600SemiBold_Italic.ttf")
    graph = (
        f"[1:a]aformat=channel_layouts=mono,showwaves=s=960x520:mode=cline:rate={FPS}:colors=white:scale=sqrt,format=gray[mask];"
        f"[2:v]format=rgba[tint];[tint][mask]alphamerge[wave];"
        f"[0:v][wave]overlay=60:660:shortest=1[bgw];[bgw][3:v]overlay=240:140,"
        + (f"drawtext=fontfile='{serif}':textfile='{_esc(cap_file)}':expansion=none:fontsize=64:fontcolor=white:"
           f"line_spacing=24:text_align=C:x=(w-tw)/2:y=1280," if caption else "")
        + f"drawtext=fontfile='{bold}':text='Listen on anonixx.com':expansion=none:fontsize=48:fontcolor=0xFFFFFFB3:x=(w-tw)/2:y=1740,"
        f"scale={OUT_SIZE}[v]"
    )
    async with heavy_slot:
        return await _encode(drop, graph, out)


async def _encode(drop: dict, graph: str, out: str) -> bool:
    proc = await asyncio.create_subprocess_exec(
        _ffmpeg(), "-hide_banner", "-nostdin", "-y", "-filter_threads", "1",
        "-loop", "1", "-framerate", str(FPS), "-i", str(_background(str(drop["_id"]))),
        "-i", drop["media_url"],
        "-loop", "1", "-framerate", str(FPS), "-i", str(ASSETS / "audiogram" / "wave.png"),
        "-loop", "1", "-framerate", str(FPS), "-i", str(ASSETS / "audiogram" / "wordmark.png"),
        "-filter_complex", graph, "-map", "[v]", "-map", "1:a",
        "-t", str(MAX_SECONDS), "-shortest",
        "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-tune", "stillimage", "-crf", "27", "-pix_fmt", "yuv420p", "-r", str(FPS),
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out,
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, err = await asyncio.wait_for(proc.communicate(), TIMEOUT)
    except asyncio.TimeoutError:
        proc.kill()
        return False
    if proc.returncode != 0:
        log.warning("Audiogram ffmpeg failed: %s", err.decode("utf-8", "ignore")[-600:])
        return False
    return os.path.getsize(out) > 1024


async def _make(db, drop: dict) -> Optional[str]:
    await db["drops"].update_one({"_id": drop["_id"]}, {"$inc": {"audiogram_hd_tries": 1}})
    work = tempfile.mkdtemp(prefix="audiogram-")
    try:
        out = os.path.join(work, "out.mp4")
        if not await _render(drop, out, work):
            await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {"audiogram_hd_failed": True}})
            return None
        url = await asyncio.to_thread(r2_storage.upload_path_at, out, f"anonixx/audiograms/hd/{drop['_id']}.mp4", "video/mp4")
        await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {"audiogram_hd_url": url}})
        return url
    finally:
        shutil.rmtree(work, ignore_errors=True)


async def ensure_audiogram(db, drop_id: str) -> Optional[str]:
    """The drop's share video, made on first ask. Concurrent asks for one drop share a single render."""
    drop = await db["drops"].find_one(
        {"_id": ObjectId(drop_id), "media_type": "voice", "is_active": True},
        {"media_url": 1, "confession": 1, "audiogram_hd_url": 1, "audiogram_hd_failed": 1, "audiogram_hd_tries": 1},
    )
    if not drop or not drop.get("media_url"):
        return None
    if drop.get("audiogram_hd_url"):
        return drop["audiogram_hd_url"]
    if not r2_storage.is_configured() or drop.get("audiogram_hd_failed") or drop.get("audiogram_hd_tries", 0) >= MAX_TRIES:
        return None
    job = _jobs.get(drop_id)
    if job is None:
        job = asyncio.create_task(_make(db, drop))
        _jobs[drop_id] = job
        job.add_done_callback(lambda _: _jobs.pop(drop_id, None))
    return await asyncio.shield(job)
