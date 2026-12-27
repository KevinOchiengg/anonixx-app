"""A voice drop drawn as it looks in the feed: its own doodle wall, the coral splashes, and the wave that follows
the voice. Twin of Web/lib/doodleWall.ts and Web/components/AudioStage.tsx (keep them in step); the drawings in
assets/social/doodles.json are taken from there, without the explicit ones, which never leave Anonixx."""
import json
import math
import re
from functools import lru_cache
from typing import Iterator, Optional

from PIL import Image, ImageDraw

from app.services.audiogram import ASSETS
from app.services.social_text import BOLD, load_font

W, H = 720, 1280
NIGHT = (11, 15, 24)
CORAL = (255, 99, 74)
WALL_W, WALL_H, CELL, ICON_GRID = 420, 900, 58, 64
SPLASH_W, SPLASH_H = 400, 820
FINE = 2                     # the wall is drawn this much larger, then shrunk, for smooth lines

STEP = 0.1                   # seconds of sound behind each character of the envelope
WAVE_BARS, BAR, GAP = 86, 4, 2
WAVE_W, WAVE_H, TIME_H = WAVE_BARS * (BAR + GAP) - GAP, 420, 44
WAVE_STOPS = ((143, 209, 79), (255, 178, 26), (255, 122, 26), (255, 59, 48), (255, 31, 107))
UNPLAYED = 0.3
LIGHT_UP = 0.4               # seconds a bar takes to change colour


@lru_cache(maxsize=1)
def _art() -> dict:
    return json.loads((ASSETS / "social" / "doodles.json").read_text(encoding="utf-8"))


# ── The wall ─────────────────────────────────────────────────────
def _imul(a: int, b: int) -> int:
    return (a * b) & 0xFFFFFFFF


def _rng(seed: str):
    h = 2166136261
    for ch in seed:
        h = _imul(h ^ ord(ch), 16777619)

    def draw() -> float:
        nonlocal h
        h = (h + 0x6D2B79F5) & 0xFFFFFFFF
        t = _imul(h ^ (h >> 15), h | 1)
        t ^= (t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    return draw


def _round(v: float) -> int:
    return math.floor(v + 0.5)   # as JavaScript rounds


def build_wall(seed: str) -> dict:
    """The drop's colour, doodles and splash direction: the same ones the feed shows."""
    art, r = _art(), _rng(seed)
    rgb = art["palettes"][int(r() * len(art["palettes"]))]
    deck = [key for _, key in sorted(((r(), key) for key in art["icons"]), key=lambda pair: pair[0])]
    favourites, doodles, n = art["favourites"], [], 0
    for row, y in enumerate(range(0, WALL_H, CELL)):
        x = (row % 2) * (CELL / 2) - CELL / 2
        while x < WALL_W:
            if r() < 0.34:
                key = favourites[int(r() * len(favourites))]
            else:
                key = deck[n % len(deck)]
                n += 1
            doodles.append({
                "x": _round(x + (r() - 0.5) * 10), "y": _round(y + (r() - 0.5) * 10), "s": 38 + int(r() * 16),
                "r": _round((r() - 0.5) * 50), "o": _round((0.12 + r() * 0.12) * 100) / 100, "icon": key,
            })
            x += CELL
    return {"rgb": tuple(rgb), "doodles": doodles, "flip": art["flips"][int(r() * len(art["flips"]))]}


_TOKEN = re.compile(r"[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)")
_COUNT = {"M": 2, "L": 2, "H": 1, "V": 1, "Q": 4, "C": 6, "A": 7, "Z": 0}


def _arc(x0, y0, r, large, sweep, x1, y1) -> list[tuple[float, float]]:
    half = math.hypot(x1 - x0, y1 - y0) / 2
    if not half:
        return []
    r = max(r, half)
    away = math.sqrt(max(0.0, r * r - half * half)) * (1 if large == sweep else -1)
    cx = (x0 + x1) / 2 + away * (y1 - y0) / (2 * half)
    cy = (y0 + y1) / 2 - away * (x1 - x0) / (2 * half)
    a0, turn = math.atan2(y0 - cy, x0 - cx), math.atan2(y1 - cy, x1 - cx) - math.atan2(y0 - cy, x0 - cx)
    if sweep and turn <= 0:
        turn += 2 * math.pi
    elif not sweep and turn >= 0:
        turn -= 2 * math.pi
    steps = max(4, math.ceil(abs(turn) / 0.3))
    return [(cx + r * math.cos(a0 + turn * i / steps), cy + r * math.sin(a0 + turn * i / steps)) for i in range(1, steps + 1)]


@lru_cache(maxsize=256)
def flatten(path: str) -> list[list[tuple[float, float]]]:
    """An SVG path as lines of points. Arcs are always circles here."""
    tokens, lines, at, x, y, cmd = _TOKEN.findall(path), [], 0, 0.0, 0.0, "M"
    while at < len(tokens):
        if tokens[at].isalpha():
            cmd = tokens[at]
            at += 1
        kind = cmd.upper()
        v = [float(t) for t in tokens[at:at + _COUNT[kind]]]
        at += _COUNT[kind]
        dx, dy = (x, y) if cmd.islower() else (0.0, 0.0)
        if kind == "Z":
            lines[-1].append(lines[-1][0])
            x, y = lines[-1][0]
            continue
        if kind == "M":
            x, y = v[0] + dx, v[1] + dy
            lines.append([(x, y)])
            cmd = "l" if cmd.islower() else "L"   # more points after a move are lines
            continue
        if kind == "H":
            points = [(v[0] + dx, y)]
        elif kind == "V":
            points = [(x, v[0] + dy)]
        elif kind == "L":
            points = [(v[0] + dx, v[1] + dy)]
        elif kind == "A":
            points = _arc(x, y, v[0], bool(v[3]), bool(v[4]), v[5] + dx, v[6] + dy)
        else:
            ends = [(x, y)] + [(v[i] + dx, v[i + 1] + dy) for i in range(0, len(v), 2)]
            points = []
            for i in range(1, 11):
                t, held = i / 10, ends
                while len(held) > 1:
                    held = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(held, held[1:])]
                points.append(held[0])
        lines[-1] += points
        if points:
            x, y = points[-1]
    return lines


def _cover(width: int, height: int) -> tuple[float, float, float]:
    """(scale, left, top) that fills the picture and keeps the middle, like the feed's wall."""
    scale = max(W / width, H / height) * FINE
    return scale, (W * FINE - width * scale) / 2, (H * FINE - height * scale) / 2


def _doodles(wall: dict) -> Image.Image:
    mask = Image.new("L", (W * FINE, H * FINE), 0)
    draw = ImageDraw.Draw(mask)
    scale, left, top = _cover(WALL_W, WALL_H)
    for d in wall["doodles"]:
        size, angle = d["s"] / ICON_GRID * scale, math.radians(d["r"])
        cos, sin = math.cos(angle) * size, math.sin(angle) * size
        ox, oy = left + d["x"] * scale, top + d["y"] * scale
        width, fill = max(1, round(1.15 * size)), round(255 * d["o"])
        for path in _art()["icons"][d["icon"]]:
            for line in flatten(path):
                points = [(ox + (px - 32) * cos - (py - 32) * sin + 32 * size, oy + (px - 32) * sin + (py - 32) * cos + 32 * size) for px, py in line]
                draw.line(points, fill=fill, width=width, joint="curve")
    return mask.resize((W, H), Image.LANCZOS)


def _splashes(flip: list[int]) -> Image.Image:
    mask = Image.new("L", (W * FINE, H * FINE), 0)
    draw = ImageDraw.Draw(mask)
    scale, left, top = _cover(SPLASH_W, SPLASH_H)
    for splash in _art()["splashes"]:
        for line in flatten(splash["d"]):
            points = [(left + px * scale, top + py * scale) for px, py in line]
            if splash["line"]:
                draw.line(points, fill=round(255 * splash["o"]), width=round(1.6 * scale), joint="curve")
            elif len(points) > 2:
                draw.polygon(points, fill=round(255 * splash["o"]))
    if flip[0] < 0:
        mask = mask.transpose(Image.FLIP_LEFT_RIGHT)
    if flip[1] < 0:
        mask = mask.transpose(Image.FLIP_TOP_BOTTOM)
    return mask.resize((W, H), Image.LANCZOS)


def _light(stops: tuple[tuple[float, float], ...], strength: float) -> Image.Image:
    """A round light from the middle of the wave out to the furthest corner: (distance, alpha) stops."""
    cx, cy = W * 0.5, H * 0.48
    far = math.ceil(math.hypot(max(cx, W - cx), max(cy, H - cy)))
    away = Image.radial_gradient("L").resize((2 * far, 2 * far), Image.BICUBIC).crop((far - round(cx), far - round(cy), far - round(cx) + W, far - round(cy) + H))

    def alpha(v: int) -> int:
        d = v / 255
        for (d0, a0), (d1, a1) in zip(stops, stops[1:]):
            if d <= d1:
                return round(255 * strength * (a0 + (a1 - a0) * max(0.0, d - d0) / (d1 - d0)))
        return round(255 * strength * stops[-1][1])
    return away.point(alpha)


def wall_picture(seed: str, level: float) -> Image.Image:
    """The wall as the feed lights it at this loudness (0 to 1). The feed's light drifts too slowly to see move."""
    wall = build_wall(seed)
    img = Image.new("RGB", (W, H), NIGHT)
    img.paste(wall["rgb"], mask=_doodles(wall))
    img.paste(NIGHT, mask=_light(((0, 0.5), (0.22, 0.12), (0.78, 0.82)), 1 - level * 0.55))
    img.paste(wall["rgb"], mask=_light(((0, 0.16), (0.62, 0)), 0.2 + level * 0.8))
    img.paste(CORAL, mask=_splashes(wall["flip"]).point(lambda v: round(v * (0.75 + level * 0.25))))
    return img


def place_wave(title_top: float) -> tuple[int, int]:
    """(top, height) of the wave between the logo and the title. Only its thin left end passes under the logo,
    so the tall middle may rise beside it; a very tall title makes the wave shorter."""
    middle = max(292.0, min((226 + title_top - TIME_H) / 2, title_top - TIME_H - 12 - WAVE_H / 2))
    height = int(min(WAVE_H, 2 * (title_top - TIME_H - 12 - middle))) // 2 * 2
    return round(middle - height / 2), height


# ── The wave ─────────────────────────────────────────────────────
def _grain(i: int, k: int) -> float:
    x = math.sin(i * 12.9898 + k * 78.233) * 43758.5453
    return x - math.floor(x)


def level_at(envelope: Optional[str], t: float) -> float:
    if envelope:
        return int(envelope[min(len(envelope) - 1, max(0, math.floor(t / STEP)))], 36) / 35
    return 0.35 + 0.2 * max(0.0, math.sin(t * 1.85)) + 0.15 * _grain(math.floor(t * 6), 3)


def wave_frame(envelope: Optional[str], t: float) -> list[float]:
    """Bar heights (0 to 1): the voice right now in the middle, a moment earlier at each bar further out."""
    half, out = (WAVE_BARS - 1) / 2, []
    for i in range(WAVE_BARS):
        d = abs(i - half)
        at = t - _round(d) * STEP
        v = 0 if at < 0 else level_at(envelope, at)
        out.append(max(0.03, min(1.0, v ** 2.2 * (1 - d / (half + 1)) ** 1.6 * (0.82 + 0.18 * _grain(i, 7)))))
    return out


def wave_color(i: int) -> tuple[int, int, int]:
    x = abs(i / (WAVE_BARS - 1) * 2 - 1) * (len(WAVE_STOPS) - 1)
    k = min(len(WAVE_STOPS) - 2, int(x))
    return tuple(_round(a * (1 - (x - k)) + b * (x - k)) for a, b in zip(WAVE_STOPS[k], WAVE_STOPS[k + 1]))


COLORS = [wave_color(i) for i in range(WAVE_BARS)]


def _bar_color(i: int, t: float, length: float) -> tuple[int, int, int, int]:
    """Faint until played, white under the playhead, then its full colour."""
    lit = min(1.0, max(0.0, (t - i * length / WAVE_BARS) / LIGHT_UP))
    settled = min(1.0, max(0.0, (t - (i + 1) * length / WAVE_BARS) / LIGHT_UP))
    white = lit * (1 - settled)
    return (*(round(c + (255 - c) * white) for c in COLORS[i]), round(255 * (UNPLAYED + (1 - UNPLAYED) * lit)))


def _clock(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def wave_frames(envelope: Optional[str], seconds: float, length: float, fps: int, height: int = WAVE_H) -> Iterator[bytes]:
    """The wave and the time under it, as raw RGBA frames, WAVE_W by height + TIME_H. seconds are shown of a voice this long."""
    font, middle = load_font(BOLD, 24), height // 2
    step, before, now = -1, None, None
    for n in range(math.ceil(seconds * fps)):
        t = n / fps
        if int(t / STEP + 1e-6) != step:   # heights change ten times a second and glide in between
            step = int(t / STEP + 1e-6)
            before, now = now, wave_frame(envelope, step * STEP + 1e-6)
        part = min(1.0, t / STEP + 1e-6 - step + 1 / (fps * STEP))
        img = Image.new("RGBA", (WAVE_W, height + TIME_H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        for i in range(WAVE_BARS):
            was = before[i] if before else now[i]
            reach = max(3, round((was + (now[i] - was) * part) * height / 2))
            x = i * (BAR + GAP)
            draw.rectangle((x, middle - reach, x + BAR - 1, middle + reach - 1), fill=_bar_color(i, t, length))
        draw.text((WAVE_W / 2, height + 8), f"{_clock(t)} / {_clock(length)}", font=font, fill=(255, 255, 255, 184), anchor="ma")
        yield img.tobytes()
