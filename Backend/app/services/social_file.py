"""Files for sharing a drop on other apps by hand, dressed as Anonixx (super admin). Two looks at 1080x1920:
"clean" (social_motion.py) is for TikTok, X and Clapper, "home" is the Anonixx home screen for Telegram.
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

from app.services import social_motion as motion
from app.services.audiogram import ASSETS, _background
from app.services.social_text import BOLD, MEDIUM, SERIF, clean_lines, cut, load_font, wrap
from app.utils import r2_storage
from app.utils.audio_extract import _ffmpeg, heavy_slot

log = logging.getLogger(__name__)

Look = Literal["clean", "home"]

SIZE = (1080, 1920)
VIDEO_SIZE = "720:1280"
NIGHT = "0x0b0f18"
MAX_SECONDS = 140          # the longest video a free X account can post
MAX_VOICE_SECONDS = 60
MAX_CLEAN_SECONDS = 60     # the moving look costs the server about twice as much a second
FPS = 20
TIMEOUT = 480
VERSIONS = {"clean": 2, "home": 1}   # raise one when its look changes, so its files are made again

# The home screen: the area the media fills, where the title ends, its width, headline and body sizes, the reading area
LEFT = 52
AREA = {"clean": (0, 1920), "home": (168, 1723)}
TITLE_END, TITLE_WIDTH, HEAD, BODY, READ_AREA = 1516, 800, 84, 50, (250, 1490)
TEXT_SIZES = (76, 66, 58)
MAX_PAGES = 6

_jobs: dict[str, asyncio.Task] = {}


# ── Words ────────────────────────────────────────────────────────
def _title(text: Optional[str]) -> list[tuple[str, ImageFont.FreeTypeFont, int]]:
    """The caption over a photo, video or voice, like the feed: first line as the headline, the rest under it."""
    lines = clean_lines(text)
    if not lines:
        return []
    head, body = load_font(SERIF, HEAD), load_font(MEDIUM, BODY)
    if len(lines) == 1 and len(wrap(lines[0], head, TITLE_WIDTH)) > 2:   # too long for a headline
        return [(line, body, round(BODY * 1.35)) for line in cut(wrap(lines[0], body, TITLE_WIDTH), 5)]
    rows = [(line, head, round(HEAD * 1.14)) for line in cut(wrap(lines[0], head, TITLE_WIDTH), 3)]
    if len(lines) > 1:
        rest = cut(wrap(" ".join(lines[1:]), body, TITLE_WIDTH), 2)
        rows += [(line, body, round(BODY * 1.35)) for line in rest]
    return rows


def _pages(text: str) -> list[list[tuple[str, ImageFont.FreeTypeFont, int]]]:
    """A written drop as screens to read: the biggest type that fits one screen, or several screens."""
    lines = clean_lines(text)
    top, bottom = READ_AREA
    room = bottom - top - 110   # the label above the words
    rows: list = []
    for size in TEXT_SIZES:
        body, head, rows = load_font(MEDIUM, size), load_font(SERIF, round(size * 1.3)), []
        for i, line in enumerate(lines):
            font, px = (head, round(size * 1.3)) if i == 0 and len(lines) > 1 else (body, size)
            wrapped = wrap(line, font, TITLE_WIDTH + 60)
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


def _frame(text: Optional[str], out: str) -> None:
    """The see-through home screen with the title, laid over the media."""
    with Image.open(ASSETS / "social" / "home.png") as frame:
        words = Image.new("RGBA", SIZE, (0, 0, 0, 0))
        rows = _title(text)
        _draw(words, rows, TITLE_END - sum(r[2] for r in rows))
        Image.alpha_composite(frame.convert("RGBA"), words).save(out, compress_level=1)


def _text_screens(drop: dict, work: str) -> list[tuple[str, float]]:
    """(picture, seconds) for each screen of a written drop."""
    with Image.open(_background(str(drop["_id"]))) as wall, Image.open(ASSETS / "social" / "home_text.png") as frame:
        base = Image.alpha_composite(wall.convert("RGBA").resize(SIZE), frame.convert("RGBA"))
    top, bottom = READ_AREA
    label, out = load_font(BOLD, 34), []
    for i, page in enumerate(_pages(drop.get("confession") or "")):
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
_H264 = ["-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-rc-lookahead", "10", "-maxrate", "2200k", "-bufsize", "4400k"]
_AAC = ["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]


def _fit(look: Look, width: int) -> str:
    """Tall media fills its area; wide media sits in the middle on the night background."""
    ratio = width / SIZE[0]
    top, bottom = (round(v * ratio) for v in AREA[look])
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
            _ffmpeg(), "-hide_banner", "-nostdin", "-y", "-filter_threads", "1", "-filter_complex_threads", "1", *args,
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


async def _video(src: str, frame: str, out: str) -> bool:
    return await _run([
        "-threads", "2", "-i", src, "-i", frame,
        "-filter_complex", f"[0:v]{_fit("home", 720)}[v0];[1:v]scale={VIDEO_SIZE}[f];[v0][f]overlay=0:0[v]",
        "-map", "[v]", "-map", "0:a:0?", "-t", str(MAX_SECONDS), "-fpsmax", "30", *_H264, "-preset", "veryfast", "-crf", "24", *_AAC, out,
    ])


def _wave_graph(y: int) -> str:
    """The doodle wall (input 0) with a wave (tint: input 2) moving to the sound (input 1).  -> [w]"""
    return (
        f"[1:a]aformat=channel_layouts=mono,showwaves=s=640x346:mode=cline:rate={FPS}:colors=white:scale=sqrt,format=gray[mask];"
        f"[2:v]scale=640:346,format=rgba[tint];[tint][mask]alphamerge[wave];[0:v]scale={VIDEO_SIZE}[wall];"
        f"[wall][wave]overlay=40:{y}:shortest=1[w];"
    )


async def _voice(drop: dict, frame: str, out: str) -> bool:
    return await _run([
        "-loop", "1", "-framerate", str(FPS), "-i", str(_background(str(drop["_id"]))),
        "-i", drop["media_url"],
        "-loop", "1", "-framerate", str(FPS), "-i", str(ASSETS / "audiogram" / "wave.png"),
        "-i", frame,
        "-filter_complex",
        f"{_wave_graph(373)}[3:v]scale={VIDEO_SIZE}[f];[w][f]overlay=0:0[v]",
        "-map", "[v]", "-map", "1:a", "-t", str(MAX_VOICE_SECONDS), "-shortest",
        *_H264, "-preset", "ultrafast", "-tune", "stillimage", "-crf", "26", "-r", str(FPS), *_AAC, out,
    ])


async def _text(drop: dict, work: str, out: str) -> bool:
    screens = await asyncio.to_thread(_text_screens, drop, work)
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


# ── The clean look ───────────────────────────────────────────────
async def _probe(src: str) -> tuple[float, float, bool]:
    """(seconds, frames a second, has sound); seconds is 0 when it can't be read."""
    proc = await asyncio.create_subprocess_exec(
        _ffmpeg(), "-hide_banner", "-nostdin", "-i", src, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, err = await asyncio.wait_for(proc.communicate(), 60)
    except asyncio.TimeoutError:
        proc.kill()
        return 0.0, 0.0, False
    info = err.decode("utf-8", "ignore")
    length = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
    fps = re.search(r"Video:.*?([\d.]+) fps", info)
    seconds = int(length[1]) * 3600 + int(length[2]) * 60 + float(length[3]) if length else 0.0
    return seconds, float(fps[1]) if fps else 0.0, "Audio:" in info


def _pictures(paths: list[str]) -> list[str]:
    return [arg for path in paths for arg in ("-threads", "1", "-i", path)]


async def _clean_text(drop: dict, work: str, out: str) -> bool:
    scene = await asyncio.to_thread(motion.story_scene, drop.get("confession") or "", work)
    glows = await asyncio.to_thread(motion.save_glows, work)
    # A silent track, because some apps refuse a video without sound.
    return await _run([
        *_pictures(glows), *_pictures([layer.path for layer in scene.layers]), "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-filter_complex", motion.night_graph(0, scene.seconds) + motion.layers_graph(scene, len(glows)),
        "-map", "[v]", "-map", f"{len(glows) + len(scene.layers)}:a", "-t", f"{scene.seconds:.2f}",
        *_H264, "-preset", "veryfast", "-crf", "21", *_AAC, out,
    ])


async def _clean_media(drop: dict, src: str, work: str, out: str) -> bool:
    """A video, or a voice over the doodle wall, that ends on the Anonixx end screen."""
    voice = drop.get("media_type") == "voice"
    length, fps, sound = await _probe(src)
    if not length:
        return False
    rest = f"{'Hear' if voice else 'Watch'} the rest on {motion.SITE}" if length > MAX_CLEAN_SECONDS + 1 else None
    length = min(length, MAX_CLEAN_SECONDS)
    scene = await asyncio.to_thread(motion.media_scene, drop.get("confession"), length, work, rest)
    pictures = _pictures([layer.path for layer in scene.layers])
    held = f"tpad=stop_mode=clone:stop_duration={motion.END_SECONDS},format=yuv420p[base];"
    if voice:
        inputs = ["-threads", "1", "-loop", "1", "-framerate", str(FPS), "-i", str(_background(str(drop["_id"]))), "-t", f"{length:.2f}", "-i", src,
                  "-threads", "1", "-loop", "1", "-framerate", str(FPS), "-i", str(ASSETS / "audiogram" / "wave.png")]
        base, audio, first = f"{_wave_graph(190)}[w]fps={FPS},{held}", 1, 3
    else:
        rate = min(fps, motion.FPS) if fps >= 10 else motion.FPS
        inputs, audio, first = ["-threads", "2", "-t", f"{length:.2f}", "-i", src], 0, 1
        base = f"[0:v]{_fit('clean', 720)},fps={rate:g},{held}"
    if sound:
        sound_graph = f";[{audio}:a:0]afade=t=out:st={max(0, length - 0.4):.2f}:d=0.4,apad[a]"
    else:
        sound_graph = ";anullsrc=r=44100:cl=stereo[a]"
    return await _run([
        *inputs, *pictures, "-filter_complex", base + motion.layers_graph(scene, first) + sound_graph,
        "-map", "[v]", "-map", "[a]", "-t", f"{scene.seconds:.2f}", *_H264, "-preset", "veryfast", "-crf", "24", *_AAC, out,
    ])


# ── Files ────────────────────────────────────────────────────────
def kind_of(drop: dict) -> Literal["video", "photo"]:
    return "photo" if drop.get("media_type") == "image" else "video"


def _signature(drop: dict, look: Look) -> str:
    """Changes when the words, the media or the look change, so an edited drop gets new files."""
    parts = [str(VERSIONS[look]), drop.get("confession") or "", drop.get("media_url") or "", *(drop.get("images") or [])]
    return hashlib.sha1("\n".join(parts).encode()).hexdigest()[:10]


def ready(drop: dict, look: Look) -> Optional[list[str]]:
    made = (drop.get("social_files") or {}).get(look) or {}
    return made.get("urls") if made.get("sig") == _signature(drop, look) else None


async def _make(db, drop: dict, look: Look) -> Optional[list[str]]:
    work = tempfile.mkdtemp(prefix="social-")
    sig, media = _signature(drop, look), (drop.get("media_type") or "text").lower()
    key = f"anonixx/social/{drop['_id']}-{look}-{sig}"
    try:
        urls = []
        if media == "image":
            for i, src in enumerate(drop.get("images") or [drop["media_url"]]):
                frame, out = os.path.join(work, f"frame{i}.png"), os.path.join(work, f"{i}.jpg")
                caption = drop.get("confession") if i == 0 else None
                if look == "clean":
                    await asyncio.to_thread(motion.still_frame, caption, SIZE, frame)
                else:
                    await asyncio.to_thread(_frame, caption, frame)
                if not await _photo(src, look, frame, out):
                    return None
                urls.append(await asyncio.to_thread(r2_storage.upload_path_at, out, f"{key}-{i}.jpg", "image/jpeg"))
        else:
            out = os.path.join(work, "out.mp4")
            src = drop.get("media_download_url") or drop.get("media_url") if media == "video" else drop.get("media_url")
            if look == "clean":
                made = await (_clean_text(drop, work, out) if media == "text" else _clean_media(drop, src, work, out))
            elif media == "text":
                made = await _text(drop, work, out)
            else:
                frame = os.path.join(work, "frame.png")
                await asyncio.to_thread(_frame, drop.get("confession"), frame)
                made = await (_voice(drop, frame, out) if media == "voice" else _video(src, frame, out))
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
    return f"{drop['_id']}:{look}:{_signature(drop, look)}"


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
