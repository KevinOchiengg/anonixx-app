"""The "clean" look every other app gets: the first line big, then the story, then the Anonixx end screen.
Pillow draws each piece once and ffmpeg moves them, so the server never draws frame by frame. Sizes are for
720x1280; everything stays clear of those apps' own buttons (right) and caption (bottom)."""
import os
import re
from dataclasses import dataclass, field
from typing import Optional

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app.services.audiogram import ASSETS
from app.services.social_text import BOLD, MEDIUM, SERIF, clean_lines, load_font, with_dots, wrap, wrap_even

W, H = 720, 1280
FPS = 30
MOTTO = "Where secrets meet."
SITE, READ_REST = "anonixx.com", "Read the rest on anonixx.com"
NIGHT, WHITE, CORAL = (11, 15, 24), (255, 255, 255, 255), (255, 157, 140, 255)

LEFT, PAD = 40, 12              # PAD: room for the soft shadow around the words
HOOK_WIDTH, STORY_WIDTH, TITLE_WIDTH = 600, 590, 540
STORY_TOP, STORY_BOTTOM = 336, 930   # below the logo, above the other app's name and caption
BOTTOM = 900
LOGO_TOP, LABEL_GAP = 174, 66   # the logo clears X's back arrow and TikTok's search bar
HOOKS = ((104, 3, 0.60), (88, 4, 0.65), (74, 5, 0.70), (62, 5, 0.74))   # size, most lines, size after it moves
VOICE_HOOKS = ((62, 2), (54, 2), (46, 3))   # smaller, so the wave keeps its full size
MOVE, FADE, END_SECONDS = 0.6, 0.4, 2.4

_SENTENCE = re.compile(r"(?<=[.!?…])\s+")


@dataclass
class Layer:
    """One drawn piece: where it sits, when it fades in, and how it moves."""
    path: str
    x: float
    y: str                      # an ffmpeg expression in t
    start: Optional[float] = None
    fade: float = FADE
    end: Optional[float] = None
    scale: Optional[str] = None


@dataclass
class Scene:
    layers: list[Layer] = field(default_factory=list)
    end_at: float = 0.0         # when the end screen starts

    @property
    def seconds(self) -> float:
        return self.end_at + END_SECONDS


# ── Words ────────────────────────────────────────────────────────
def split_story(text: Optional[str]) -> tuple[str, list[str]]:
    """The opening line, and the rest one sentence at a time."""
    parts = [s for line in clean_lines(text) for s in _SENTENCE.split(line) if s]
    if not parts:
        return "", []
    hook = parts.pop(0)
    while parts and len(hook.split()) < 3:   # "So." isn't an opening
        hook = f"{hook} {parts.pop(0)}"
    return hook, parts


def fit_hook(hook: str) -> tuple[int, list[str], float, str]:
    """(size, lines, size after moving, words that didn't fit) for the biggest type that holds the opening."""
    for size, most, small in HOOKS:
        lines = wrap(hook, load_font(SERIF, size), HOOK_WIDTH)
        if len(lines) <= most:
            return size, wrap_even(hook, load_font(SERIF, size), HOOK_WIDTH), small, ""
    return size, lines[:most], small, " ".join(lines[most:])


def fit_story(parts: list[str], room: int, width: int, sizes: tuple[int, ...]) -> tuple[int, list[list[str]], bool]:
    """(size, wrapped sentences, whether some had to be left out)."""
    for size in sizes:
        font, used = load_font(MEDIUM, size), 0
        for part in parts:
            used += text_height(size, len(wrap(part, font, width)))
            if used > room:
                break
        else:
            return size, [wrap_even(part, font, width) for part in parts], False
    size, room = sizes[0], room - 70   # leaves space for "Read the rest"
    font = load_font(MEDIUM, size)
    kept: list[list[str]] = []
    for part in parts:
        lines = wrap(part, font, width)
        if text_height(size, len(lines)) <= room:
            kept.append(wrap_even(part, font, width))
            room -= text_height(size, len(lines))
            continue
        fits = next((n for n in range(len(lines) - 1, 0, -1) if text_height(size, n) <= room), 0)
        if fits > 1 or (fits and not kept):
            kept.append(lines[:fits - 1] + [with_dots(lines[fits - 1])])
        break
    return size, kept, True


def line_step(name: str, size: float) -> int:
    return round(size * (1.16 if name == SERIF else 1.36))


def text_height(size: int, lines: int) -> int:
    return line_step(MEDIUM, size) * lines + 2 * PAD + 4


def _read_seconds(lines: list[str], per_word: float = 0.3) -> float:
    return max(1.5, 0.5 + per_word * sum(len(line.split()) for line in lines))


# ── Drawing ──────────────────────────────────────────────────────
def words(lines: list[str], name: str, size: int, fill=WHITE, center: int = 0) -> Image.Image:
    font, step = load_font(name, size), line_step(name, size)
    width = center or round(max(font.getlength(line) for line in lines)) + 2 * PAD + 8
    img = Image.new("RGBA", (width // 2 * 2 + 2, (step * len(lines) + 2 * PAD) // 2 * 2 + 2), (0, 0, 0, 0))
    shade = img.copy()
    x, anchor = (img.width / 2, "ma") if center else (PAD, "la")
    for target, dy, color in ((shade, 2, (0, 0, 0, 170)), (img, 0, fill)):
        draw = ImageDraw.Draw(target)
        for i, line in enumerate(lines):
            draw.text((x, 8 + i * step + dy), line, font=font, fill=color, anchor=anchor)
    out = shade.filter(ImageFilter.GaussianBlur(5))
    out.alpha_composite(img)
    return out


def art(name: str, width: int) -> Image.Image:
    with Image.open(ASSETS / "social" / f"{name}.png") as img:
        return img.convert("RGBA").resize((width, round(img.height * width / img.width / 2) * 2), Image.LANCZOS)


def shade(top: float, bottom: float, height: int = H, shift: int = 0) -> Image.Image:
    """Darkens the top and bottom of the media so the words read. shift moves the top part with the logo."""
    column = Image.new("L", (1, height))
    for y in range(height):
        up, down = min(1.0, max(0.0, (290 + shift - y) / 190)), min(1.0, max(0.0, (y - height * 0.41) / (height * 0.33)))
        column.putpixel((0, y), round(255 * max(top * up, bottom * down)))
    img = Image.new("RGBA", (W, height), NIGHT + (0,))
    img.putalpha(column.resize((W, height)))
    return img


def _glow(size: int, color: tuple, strength: float) -> Image.Image:
    fall = ImageChops.invert(Image.radial_gradient("L")).resize((size, size))
    img = Image.new("RGBA", (size, size), color + (0,))
    img.putalpha(fall.point(lambda v: round(max(0.0, (v - 75) / 180) ** 1.6 * 255 * strength)))
    return img


# Drawn small and enlarged by ffmpeg: soft light needs no detail. (size, colour, strength, x, y, sway, speed)
GLOWS = ((230, (150, 40, 70), 0.55, 20, 215, 34, 0.66), (220, (52, 74, 150), 0.42, 130, 60, 32, 0.54), (210, (255, 99, 74), 0.5, 150, 250, 38, 0.82))


def night_wall(size: tuple[int, int]) -> Image.Image:
    """The night background with its soft lights, still."""
    small = Image.new("RGBA", (W // 4, round(W // 4 * size[1] / size[0])), NIGHT + (255,))
    for glow, color, strength, x, y, _, _ in GLOWS:
        layer = Image.new("RGBA", small.size, (0, 0, 0, 0))
        layer.paste(_glow(glow, color, strength), (x - glow // 2, round(y * small.height * 4 / H) - glow // 2))
        small.alpha_composite(layer)
    return small.filter(ImageFilter.GaussianBlur(6)).resize(size, Image.BICUBIC)


def _end_words() -> Image.Image:
    motto = words([MOTTO], SERIF, 54, center=600)
    site = words([SITE], BOLD, 40, CORAL, center=600)
    logo = art("logo", 380)
    img = Image.new("RGBA", (motto.width, 260 + site.height // 2 * 2), (0, 0, 0, 0))
    img.alpha_composite(logo, ((img.width - logo.width) // 2, 0))
    img.alpha_composite(motto, (0, 142))
    img.alpha_composite(site, (0, 240))
    return img


# ── The timeline ─────────────────────────────────────────────────
def _eased(start: float, length: float) -> str:
    """0 before start, 1 after start+length, slowing down on the way."""
    return f"(1-pow(1-clip((t-{start:.2f})/{length},0,1),3))"


def _rise(y: float, start: float) -> str:
    return f"{y:.0f}+12*(1-{_eased(start, FADE)})"


class _Stage:
    def __init__(self, work: str):
        self.work, self.scene = work, Scene()

    def add(self, img: Image.Image, x: float, y, **timing) -> None:
        path = os.path.join(self.work, f"layer{len(self.scene.layers)}.png")
        img.save(path, compress_level=1)
        self.scene.layers.append(Layer(path, x, str(y), **timing))

    def backdrop(self, top: float, bottom: float) -> None:
        img = shade(top, bottom)
        img.alpha_composite(art("logo", 178), (LEFT, LOGO_TOP))
        self.add(img, 0, 0)

    def hook(self, img: Image.Image, small: float, leaves: float, y: float) -> None:
        """The opening: big in the middle, then smaller at y. The label rides on top of it."""
        middle, moved = (H - img.height) / 2 - 40, _eased(leaves, MOVE)
        path = f"{middle:.0f}+({y - middle:.1f})*{moved}"
        self.add(img, LEFT - PAD * small, path, scale=f"(1-{1 - small:.2f}*{moved})")
        self.add(art("confession", 178), LEFT, f"{path}-{LABEL_GAP}")

    def ending(self, at: float) -> Scene:
        self.scene.end_at = at
        ending = _end_words()
        self.add(night_wall((W, H)), 0, 0, start=at)
        self.add(ending, (W - ending.width) / 2, _rise(400, at + 0.2), start=at + 0.2)
        return self.scene


def story_scene(text: str, work: str) -> Scene:
    """A written drop: the opening, then a sentence at a time."""
    hook, parts = split_story(text)
    stage = _Stage(work)
    stage.backdrop(0, 0)
    if not hook:   # only emoji, which the fonts can't draw
        return stage.ending(0.6)
    size, lines, small, left_over = fit_hook(hook)
    parts = [left_over, *parts] if left_over else parts
    opening = words(lines, SERIF, size)
    leaves = max(2.0, 0.6 + 0.28 * len(hook.split()))
    y = STORY_TOP + opening.height * small + 10
    size, rows, more = fit_story(parts, round(STORY_BOTTOM - y), STORY_WIDTH, (36, 32))

    stage.hook(opening, small, leaves, STORY_TOP)
    at = leaves + MOVE + 0.1 if rows else leaves + MOVE
    for row in rows:
        stage.add(words(row, MEDIUM, size), LEFT - PAD, _rise(y, at), start=at)
        y += text_height(size, len(row))
        at += _read_seconds(row)
    if more:
        stage.add(words([READ_REST], BOLD, 38, CORAL), LEFT - PAD, _rise(y + 10, at), start=at)
        at += 2.2
    return stage.ending(at + 0.4)


def _title(opening: Optional[Image.Image], small: float, parts: list[str], rest: Optional[str] = None, most: int = 3):
    """The pieces at the bottom of a photo, video or voice, as (picture, y), and where the opening goes."""
    size, rows, more = fit_story(parts, text_height(34, most), TITLE_WIDTH, (34,)) if parts else (34, [], False)
    if more and not rows:
        rows = [[with_dots(wrap(parts[0], load_font(MEDIUM, 34), TITLE_WIDTH)[0])]]
    site = words([rest or (READ_REST if more else SITE)], BOLD, 28)
    y = BOTTOM - site.height
    pieces = [(site, y)]
    body = [line for row in rows for line in row]
    if body:
        img = words(body, MEDIUM, size)
        y -= img.height - 10
        pieces.append((img, y))
    return pieces, y - (opening.height * small - 8 if opening else 0)


def voice_scene(text: Optional[str], seconds: float, work: str, rest: Optional[str] = None) -> tuple[Scene, float]:
    """A voice drop: the title sits under the wave from the start, as in the feed. Also returns where it begins."""
    hook, parts = split_story(text)
    stage = _Stage(work)
    stage.backdrop(0, 0.45)
    opening = None
    if hook:
        for size, most in VOICE_HOOKS:
            lines = wrap(hook, load_font(SERIF, size), HOOK_WIDTH)
            if len(lines) <= most:
                lines = wrap_even(hook, load_font(SERIF, size), HOOK_WIDTH)
                break
        else:
            parts, lines = [" ".join(lines[most:]), *parts], lines[:most]
        opening = words(lines, SERIF, size)
    pieces, y = _title(opening, 1.0, [" ".join(parts)] if parts else [], rest, most=2)
    for img, piece_y in pieces:
        stage.add(img, LEFT - PAD, piece_y)
    if opening:
        stage.add(opening, LEFT - PAD, round(y))
        y -= LABEL_GAP - 10
        stage.add(art("confession", 178), LEFT, round(y))
    return stage.ending(seconds), y


def media_scene(text: Optional[str], seconds: float, work: str, rest: Optional[str] = None) -> Scene:
    """A video drop: the opening over it, then the title at the bottom while it plays.
    rest is the line for a drop that was cut short."""
    hook, parts = split_story(text)
    stage = _Stage(work)
    if not hook:
        stage.backdrop(0.72, 0.8)
        for img, y in _title(None, 1, [], rest)[0]:
            stage.add(img, LEFT - PAD, y)
        return stage.ending(seconds)
    size, lines, small, left_over = fit_hook(hook)
    opening = words(lines, SERIF, size)
    leaves = min(max(2.0, 0.6 + 0.28 * len(hook.split())), seconds * 0.4)
    pieces, y = _title(opening, small, [left_over, *parts] if left_over else parts, rest)
    stage.add(Image.new("RGBA", (W, H), NIGHT + (107,)), 0, 0, end=leaves)
    stage.backdrop(0.72, 0.8)
    stage.hook(opening, small, leaves, y)
    for img, piece_y in pieces:
        stage.add(img, LEFT - PAD, _rise(piece_y, leaves + MOVE), start=leaves + MOVE)
    return stage.ending(seconds)


# ── ffmpeg ───────────────────────────────────────────────────────
def save_glows(work: str) -> list[str]:
    paths = []
    for i, (size, color, strength, *_rest) in enumerate(GLOWS):
        paths.append(os.path.join(work, f"glow{i}.png"))
        _glow(size, color, strength).save(paths[-1])
    return paths


def night_graph(first: int, seconds: float) -> str:
    """Slow lights drifting on the night background, from the glow pictures at inputs first, first+1…  -> [base]"""
    graph, last = f"color=c=0x0b0f18:s={W // 4}x{H // 4}:r={FPS}:d={seconds:.2f},format=yuv444p[g0];", "g0"
    for i, (size, _, _, x, y, sway, speed) in enumerate(GLOWS):
        graph += (f"[{last}][{first + i}:v]overlay=x='{x - size // 2}+{sway}*sin(t*{speed}+{x})':"
                  f"y='{y - size // 2}+{sway}*cos(t*{speed}+{y})':format=yuv444[g{i + 1}];")
        last = f"g{i + 1}"
    return graph + f"[{last}]gblur=sigma=5,scale={W}:{H}:flags=bicubic,noise=c0s=5,format=yuv420p[base];"


def layers_graph(scene: Scene, first: int) -> str:
    """Lays the scene's pictures, from input number first, over [base].  -> [v]"""
    graph, last = "", "base"
    for i, layer in enumerate(scene.layers):
        chain = f"[{first + i}:v]format=yuva420p"
        moving = layer.start is not None or layer.end is not None or layer.scale
        if moving:
            chain += f",loop=-1:1,setpts=N/{FPS}/TB"
        if layer.start is not None:
            chain += f",fade=t=in:st={layer.start:.2f}:d={layer.fade}:alpha=1"
        if layer.end is not None:
            chain += f",fade=t=out:st={layer.end:.2f}:d={MOVE}:alpha=1"
        if layer.scale:
            chain += f",scale=w='trunc(iw*{layer.scale}/2)*2':h='trunc(ih*{layer.scale}/2)*2':eval=frame:flags=bicubic"
        window = (f":enable='gte(t,{layer.start:.2f})'" if layer.start is not None
                  else f":enable='lt(t,{layer.end + MOVE:.2f})'" if layer.end is not None else "")
        graph += f"{chain}[p{i}];[{last}][p{i}]overlay=x={layer.x:.0f}:y='{layer.y}'{window}[o{i}];"
        last = f"o{i}"
    return graph + f"[{last}]format=yuv420p[v]"
