"""Super admin share files: a video or photo drop with the caption on top and an "anonixx.com" watermark,
ready to post by hand on TikTok, Instagram, Facebook or WhatsApp. Made once per drop, kept on R2."""
import asyncio
import logging
import os
import shutil
import tempfile
import textwrap
from typing import Optional

from bson import ObjectId

from app.services.audiogram import ASSETS, _EMOJI, _esc
from app.utils import r2_storage
from app.utils.audio_extract import _ffmpeg, heavy_slot
from app.utils.content_mode import REVIEW_ADULT, REVIEW_SAFE, needs_media_review, socials_safe

log = logging.getLogger(__name__)

MAX_SECONDS = 180
TIMEOUT = 300
# Output width, caption size, watermark size.
VIDEO = (720, 30, 24)
PHOTO = (1080, 44, 34)

_jobs: dict[str, asyncio.Task] = {}


def shareable(drop: dict, mature_ok: bool = False) -> bool:
    """Official drops and drops whose poster agreed to socials; never link ups, paid or unchecked media.
    18+ only when `mature_ok` (an admin switched it on, or the super admin sharing by hand)."""
    if drop.get("media_type") not in ("video", "image") or not (drop.get("media_url") or drop.get("images")):
        return False
    if not (drop.get("is_admin_drop") or drop.get("publisher_opt_in")) or drop.get("paywall"):
        return False
    if drop.get("kind") == "hookup" or (not mature_ok and not socials_safe(drop)):
        return False
    cleared = (REVIEW_SAFE, REVIEW_ADULT) if mature_ok else (REVIEW_SAFE,)
    return not needs_media_review(drop) or drop.get("media_review") in cleared


def _caption(text: Optional[str]) -> str:
    first = next((line.strip() for line in (text or "").splitlines() if line.strip()), "")
    first = " ".join(_EMOJI.sub("", first).split())
    lines = textwrap.wrap(first, 30)
    if len(lines) > 2:
        lines = lines[:2]
        lines[-1] = lines[-1].rstrip(".,;: ") + "…"
    return "\n".join(lines)


def _filter(cap_file: Optional[str], size: tuple[int, int, int]) -> str:
    width, cap, mark = size
    bold = _esc(ASSETS / "fonts" / "DMSans_700Bold.ttf")
    serif = _esc(ASSETS / "fonts" / "Fraunces_600SemiBold_Italic.ttf")
    parts = [f"scale={width}:-2"]
    if cap_file:
        parts.append(
            f"drawtext=fontfile='{serif}':textfile='{_esc(cap_file)}':expansion=none:fontsize={cap}:fontcolor=white:"
            f"line_spacing={cap // 3}:text_align=C:box=1:boxcolor=black@0.45:boxborderw={cap // 2}:x=(w-tw)/2:y={cap * 2}"
        )
    parts.append(
        f"drawtext=fontfile='{bold}':text='anonixx.com':expansion=none:fontsize={mark}:fontcolor=white@0.85:"
        f"shadowcolor=black@0.6:shadowx=1:shadowy=1:x=w-tw-{mark}:y=h-th-{mark * 2}"
    )
    return ",".join(parts)


async def _ffmpeg_run(args: list[str]) -> bool:
    async with heavy_slot:
        proc = await asyncio.create_subprocess_exec(
            _ffmpeg(), "-hide_banner", "-nostdin", "-y", *args,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
        )
        try:
            _, err = await asyncio.wait_for(proc.communicate(), TIMEOUT)
        except asyncio.TimeoutError:
            proc.kill()
            return False
    if proc.returncode != 0:
        log.warning("Share file ffmpeg failed: %s", err.decode("utf-8", "ignore")[-600:])
        return False
    return True


async def _make(db, drop: dict) -> Optional[list[str]]:
    work = tempfile.mkdtemp(prefix="sharefile-")
    did = str(drop["_id"])
    try:
        caption = _caption(drop.get("confession"))
        cap_file = None
        if caption:
            cap_file = os.path.join(work, "caption.txt")
            with open(cap_file, "w", encoding="utf-8", newline="\n") as f:
                f.write(caption)
        urls: list[str] = []
        if drop["media_type"] == "video":
            out = os.path.join(work, "out.mp4")
            ok = await _ffmpeg_run([
                "-threads", "2", "-i", drop.get("media_download_url") or drop["media_url"],
                "-vf", _filter(cap_file, VIDEO), "-map", "0:v:0", "-map", "0:a:0?", "-t", str(MAX_SECONDS),
                "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out,
            ])
            if not ok or os.path.getsize(out) < 1024:
                raise RuntimeError("video")
            urls.append(await asyncio.to_thread(r2_storage.upload_path_at, out, f"anonixx/shares/{did}.mp4", "video/mp4"))
        else:
            for i, src in enumerate(drop.get("images") or [drop["media_url"]]):
                out = os.path.join(work, f"{i}.jpg")
                if not await _ffmpeg_run(["-i", src, "-vf", _filter(cap_file if i == 0 else None, PHOTO), "-frames:v", "1", "-q:v", "3", out]):
                    raise RuntimeError("photo")
                urls.append(await asyncio.to_thread(r2_storage.upload_path_at, out, f"anonixx/shares/{did}-{i}.jpg", "image/jpeg"))
        await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {"share_files": urls}})
        return urls
    except Exception as e:
        log.warning("Share file for drop %s failed: %s", did, e)
        return None
    finally:
        shutil.rmtree(work, ignore_errors=True)


async def ensure_share_files(db, drop_id: str, mature_ok: bool = False) -> Optional[tuple[str, list[str]]]:
    """(kind, urls) for a shareable drop, made on first ask. None if the drop can't be shared or the render failed."""
    drop = await db["drops"].find_one({"_id": ObjectId(drop_id), "is_active": True})
    if not drop or not shareable(drop, mature_ok):
        return None
    kind = "video" if drop["media_type"] == "video" else "photo"
    if drop.get("share_files"):
        return kind, drop["share_files"]
    if not r2_storage.is_configured():
        return None
    job = _jobs.get(drop_id)
    if job is None:
        job = asyncio.create_task(_make(db, drop))
        _jobs[drop_id] = job
        job.add_done_callback(lambda _: _jobs.pop(drop_id, None))
    urls = await asyncio.shield(job)
    return (kind, urls) if urls else None
