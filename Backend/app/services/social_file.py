"""Files for sharing a drop on other apps by hand, dressed as Anonixx (super admin). Two looks at 1080x1920:
"clean" keeps clear of TikTok's and Clapper's own buttons, "home" is the Anonixx home screen for X and Telegram.
Videos, voices and written drops become 720x1280 videos; photos stay photos. Made once per look, kept on R2."""
import asyncio
import hashlib
import logging
import os
import re
import shutil
import tempfile
from typing import Literal, Optional

from PIL import Image, ImageDraw, ImageFont

from app.services.audiogram import ASSETS, _EMOJI, _background
from app.utils import r2_storage
from app.utils.audio_extract import _ffmpeg, heavy_slot

log = logging.getLogger(__name__)

Look = Literal["clean", "home"]

SIZE = (1080, 1920)
VIDEO_SIZE = "720:1280"
NIGHT = "0x0b0f18"
MAX_SECONDS = 140          # the longest video a free X account can post
MAX_VOICE_SECONDS = 60
FPS = 20
TIMEOUT = 480
VERSION = 1                # raise it when a look changes, so files are made again

SERIF, BOLD, MEDIUM = "Fraunces_600SemiBold_Italic.ttf", "DMSans_700Bold.ttf", "DMSans_500Medium.ttf"
LEFT = 52
# top and bottom of the area the media fills, where the title ends, title width, headline and body sizes
LAYOUT = {
    "clean": {"area": (0, 1920), "title_end": 1344, "width": 780, "head": 92, "body": 54, "text": (280, 1320)},
    "home": {"area": (168, 1723), "title_end": 1516, "width": 800, "head": 84, "body": 50, "text": (250, 1490)},
}
TEXT_SIZES = (76, 66, 58)
MAX_PAGES = 6
_MARKS = re.compile(r"(?<!\w)([*_])(?=\S)(.+?)(?<=\S)\1(?!\w)")

_jobs: dict[str, asyncio.Task] = {}


# ── Words ────────────────────────────────────────────────────────
def _font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(ASSETS / "fonts" / name), size)


def _clean(text: Optional[str]) -> list[str]:
    """The drop's lines without emoji (the fonts have none) or *bold* / _italic_ marks."""
    lines = (" ".join(_MARKS.sub(r"\2", _EMOJI.sub("", line)).split()) for line in (text or "").splitlines())
    return [line for line in lines if line]


def _wrap(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines, line = [], ""
    for word in text.split():
        while font.getlength(word) > width:   # a word longer than the line
            cut = next(i for i in range(len(word), 0, -1) if i == 1 or font.getlength(word[:i]) <= width)
            if line:
                lines.append(line)
                line = ""
            lines.append(word[:cut])
            word = word[cut:]
        trial = f"{line} {word}".strip()
        if font.getlength(trial) <= width:
            line = trial
        else:
            lines.append(line)
            line = word
    return lines + [line] if line else lines


def _cut(lines: list[str], limit: int) -> list[str]:
    if len(lines) <= limit:
        return lines
    return lines[:limit - 1] + [lines[limit - 1].rstrip(".,;:!? ") + "…"]


def _title(text: Optional[str], look: Look) -> list[tuple[str, ImageFont.FreeTypeFont, int]]:
    """The caption over a photo, video or voice, like the feed: first line as the headline, the rest under it."""
    spec, lines = LAYOUT[look], _clean(text)
    if not lines:
        return []
    head, body = _font(SERIF, spec["head"]), _font(MEDIUM, spec["body"])
    if len(lines) == 1 and len(_wrap(lines[0], head, spec["width"])) > 2:   # too long for a headline
        return [(line, body, round(spec["body"] * 1.35)) for line in _cut(_wrap(lines[0], body, spec["width"]), 5)]
    rows = [(line, head, round(spec["head"] * 1.14)) for line in _cut(_wrap(lines[0], head, spec["width"]), 3)]
    if len(lines) > 1:
        rest = _cut(_wrap(" ".join(lines[1:]), body, spec["width"]), 2)
        rows += [(line, body, round(spec["body"] * 1.35)) for line in rest]
    return rows


def _pages(text: str, look: Look) -> list[list[tuple[str, ImageFont.FreeTypeFont, int]]]:
    """A written drop as screens to read: the biggest type that fits one screen, or several screens."""
    spec, lines = LAYOUT[look], _clean(text)
    top, bottom = spec["text"]
    room = bottom - top - 110   # the label above the words
    rows: list = []
    for size in TEXT_SIZES:
        body, head, rows = _font(MEDIUM, size), _font(SERIF, round(size * 1.3)), []
        for i, line in enumerate(lines):
            font, px = (head, round(size * 1.3)) if i == 0 and len(lines) > 1 else (body, size)
            wrapped = _wrap(line, font, spec["width"] + 60)
            rows += [(w, font, round(px * 1.3)) for w in wrapped]
            if i < len(lines) - 1:
                rows.append(("", font, round(size * 0.5)))
        if sum(r[2] for r in rows) <= room:
            return [rows]
    pages, page, used = [], [], 0
    for row in rows:
        if used + row[2] > room:
            pages.append(page)
            page, used = [], 0
        if row[0] or page:
            page.append(row)
            used += row[2]
    if page:
        pages.append(page)
    if len(pages) > MAX_PAGES:
        pages = pages[:MAX_PAGES]
        last = next(i for i in range(len(pages[-1]) - 1, -1, -1) if pages[-1][i][0])
        words, font, height = pages[-1][last]
        pages[-1][last] = (words.rstrip(".,;:!? ") + "…", font, height)
    return pages


def _seconds(page: list) -> float:
    return max(5.0, 1.8 + 0.34 * sum(len(row[0].split()) for row in page))


# ── Pictures ─────────────────────────────────────────────────────
def _draw(img: Image.Image, rows: list, y: int) -> None:
    draw = ImageDraw.Draw(img)
    for words, font, height in rows:
        if words:
            draw.text((LEFT, y + 3), words, font=font, fill=(0, 0, 0, 150), stroke_width=3, stroke_fill=(0, 0, 0, 60))
            draw.text((LEFT, y), words, font=font, fill=(255, 255, 255, 255))
        y += height


def _frame(look: Look, text: Optional[str], out: str) -> None:
    """The see-through Anonixx frame with the title, laid over the media."""
    with Image.open(ASSETS / "social" / f"{look}.png") as frame:
        words = Image.new("RGBA", SIZE, (0, 0, 0, 0))
        rows = _title(text, look)
        _draw(words, rows, LAYOUT[look]["title_end"] - sum(r[2] for r in rows))
        Image.alpha_composite(frame.convert("RGBA"), words).save(out, compress_level=1)


def _text_screens(drop: dict, look: Look, work: str) -> list[tuple[str, float]]:
    """(picture, seconds) for each screen of a written drop."""
    name = "clean" if look == "clean" else "home_text"
    with Image.open(_background(str(drop["_id"]))) as wall, Image.open(ASSETS / "social" / f"{name}.png") as frame:
        base = Image.alpha_composite(wall.convert("RGBA").resize(SIZE), frame.convert("RGBA"))
    top, bottom = LAYOUT[look]["text"]
    label, out = _font(BOLD, 34), []
    for i, page in enumerate(_pages(drop.get("confession") or "", look)):
        img = base.copy()
        y = top + max(0, (bottom - top - 110 - sum(r[2] for r in page)) // 2)
        layer = Image.new("RGBA", SIZE, (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        draw.rounded_rectangle((LEFT, y, LEFT + label.getlength("Confession") + 56, y + 66), 33, fill=(255, 99, 74, 46))
        draw.text((LEFT + 28, y + 33), "Confession", font=label, fill=(255, 157, 140, 255), anchor="lm")
        _draw(layer, page, y + 110)
        path = os.path.join(work, f"page{i}.png")
        Image.alpha_composite(img, layer).convert("RGB").save(path, compress_level=1)
        out.append((path, _seconds(page)))
    return out


# ── Encoding ─────────────────────────────────────────────────────
_H264 = ["-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p", "-maxrate", "2200k", "-bufsize", "4400k"]
_AAC = ["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]


def _fit(look: Look, width: int) -> str:
    """Tall media fills its area; wide media sits in the middle on the night background."""
    ratio = width / SIZE[0]
    top, bottom = (round(v * ratio) for v in LAYOUT[look]["area"])
    height = (bottom - top) // 2 * 2
    tall = 1.5 if look == "clean" else 1.2
    return (
        f"scale=w='if(gte(ih/iw,{tall}),max({width},{height}*iw/ih),min({width},{height}*iw/ih))':h=-2,setsar=1,"
        f"crop=w='min(iw,{width})':h='min(ih,{height})',"
        f"pad={width}:{round(SIZE[1] * ratio)}:(ow-iw)/2:{top}+({height}-ih)/2:{NIGHT}"
    )


async def _run(args: list[str]) -> bool:
    async with heavy_slot:
        proc = await asyncio.create_subprocess_exec(
            _ffmpeg(), "-hide_banner", "-nostdin", "-y", "-filter_threads", "1", *args,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
        )
        try:
            _, err = await asyncio.wait_for(proc.communicate(), TIMEOUT)
        except asyncio.TimeoutError:
            proc.kill()
            return False
    if proc.returncode != 0:
        log.warning("Social file ffmpeg failed: %s", err.decode("utf-8", "ignore")[-600:])
        return False
    return os.path.getsize(args[-1]) > 1024


async def _video(src: str, look: Look, frame: str, out: str) -> bool:
    return await _run([
        "-threads", "2", "-i", src, "-i", frame,
        "-filter_complex", f"[0:v]{_fit(look, 720)}[v0];[1:v]scale={VIDEO_SIZE}[f];[v0][f]overlay=0:0[v]",
        "-map", "[v]", "-map", "0:a:0?", "-t", str(MAX_SECONDS), "-fpsmax", "30", *_H264, "-preset", "veryfast", "-crf", "24", *_AAC, out,
    ])


async def _voice(drop: dict, look: Look, frame: str, out: str) -> bool:
    y = 520 if look == "clean" else 560
    return await _run([
        "-loop", "1", "-framerate", str(FPS), "-i", str(_background(str(drop["_id"]))),
        "-i", drop["media_url"],
        "-loop", "1", "-framerate", str(FPS), "-i", str(ASSETS / "audiogram" / "wave.png"),
        "-i", frame,
        "-filter_complex",
        f"[1:a]aformat=channel_layouts=mono,showwaves=s=640x346:mode=cline:rate={FPS}:colors=white:scale=sqrt,format=gray[mask];"
        f"[2:v]scale=640:346,format=rgba[tint];[tint][mask]alphamerge[wave];[0:v]scale={VIDEO_SIZE}[wall];"
        f"[wall][wave]overlay=40:{round(y / 1.5)}:shortest=1[w];[3:v]scale={VIDEO_SIZE}[f];[w][f]overlay=0:0[v]",
        "-map", "[v]", "-map", "1:a", "-t", str(MAX_VOICE_SECONDS), "-shortest",
        *_H264, "-preset", "ultrafast", "-tune", "stillimage", "-crf", "26", "-r", str(FPS), *_AAC, out,
    ])


async def _text(drop: dict, look: Look, work: str, out: str) -> bool:
    screens = await asyncio.to_thread(_text_screens, drop, look, work)
    listing = os.path.join(work, "screens.txt")
    with open(listing, "w", encoding="utf-8", newline="\n") as f:
        for path, seconds in screens:
            f.write(f"file '{os.path.basename(path)}'\nduration {seconds:.2f}\n")
        f.write(f"file '{os.path.basename(screens[-1][0])}'\n")   # concat needs the last picture twice
    total = sum(s for _, s in screens)
    # A silent track, because some apps refuse a video without sound.
    return await _run([
        "-f", "concat", "-safe", "0", "-i", listing, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-vf", f"scale={VIDEO_SIZE},fps={FPS}", "-map", "0:v", "-map", "1:a", "-t", f"{total:.2f}",
        *_H264, "-preset", "veryfast", "-tune", "stillimage", "-crf", "20", *_AAC, out,
    ])


async def _photo(src: str, look: Look, frame: str, out: str) -> bool:
    return await _run(["-i", src, "-i", frame, "-filter_complex", f"[0:v]{_fit(look, 1080)}[p];[p][1:v]overlay=0:0", "-frames:v", "1", "-q:v", "3", out])


# ── Files ────────────────────────────────────────────────────────
def kind_of(drop: dict) -> Literal["video", "photo"]:
    return "photo" if drop.get("media_type") == "image" else "video"


def _signature(drop: dict) -> str:
    """Changes when the words, the media or the look change, so an edited drop gets new files."""
    parts = [str(VERSION), drop.get("confession") or "", drop.get("media_url") or "", *(drop.get("images") or [])]
    return hashlib.sha1("\n".join(parts).encode()).hexdigest()[:10]


def ready(drop: dict, look: Look) -> Optional[list[str]]:
    made = (drop.get("social_files") or {}).get(look) or {}
    return made.get("urls") if made.get("sig") == _signature(drop) else None


async def _make(db, drop: dict, look: Look) -> Optional[list[str]]:
    work = tempfile.mkdtemp(prefix="social-")
    sig, media = _signature(drop), (drop.get("media_type") or "text").lower()
    key = f"anonixx/social/{drop['_id']}-{look}-{sig}"
    try:
        urls = []
        if media == "image":
            for i, src in enumerate(drop.get("images") or [drop["media_url"]]):
                frame, out = os.path.join(work, f"frame{i}.png"), os.path.join(work, f"{i}.jpg")
                await asyncio.to_thread(_frame, look, drop.get("confession") if i == 0 else None, frame)
                if not await _photo(src, look, frame, out):
                    return None
                urls.append(await asyncio.to_thread(r2_storage.upload_path_at, out, f"{key}-{i}.jpg", "image/jpeg"))
        else:
            out = os.path.join(work, "out.mp4")
            if media == "text":
                made = await _text(drop, look, work, out)
            else:
                frame = os.path.join(work, "frame.png")
                await asyncio.to_thread(_frame, look, drop.get("confession"), frame)
                made = await (_voice(drop, look, frame, out) if media == "voice"
                              else _video(drop.get("media_download_url") or drop["media_url"], look, frame, out))
            if not made:
                return None
            urls.append(await asyncio.to_thread(r2_storage.upload_path_at, out, f"{key}.mp4", "video/mp4"))
        await db["drops"].update_one({"_id": drop["_id"]}, {"$set": {f"social_files.{look}": {"sig": sig, "urls": urls}}})
        return urls
    except Exception:
        log.exception("Social file for drop %s failed", drop["_id"])
        return None
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _job_key(drop: dict, look: Look) -> str:
    return f"{drop['_id']}:{look}:{_signature(drop)}"


def is_making(drop: dict, look: Look) -> bool:
    return _job_key(drop, look) in _jobs


def start(db, drop: dict, look: Look) -> asyncio.Task:
    """Starts making the files, or joins the job already making them."""
    key = _job_key(drop, look)
    job = _jobs.get(key)
    if job is None:
        job = asyncio.create_task(_make(db, drop, look), name=f"social_{key}")
        _jobs[key] = job
        job.add_done_callback(lambda _: _jobs.pop(key, None))
    return job


async def ensure(db, drop: dict, look: Look) -> Optional[list[str]]:
    made = ready(drop, look)
    if made or not r2_storage.is_configured():
        return made
    return await asyncio.shield(start(db, drop, look))
