"""The look every shared drop gets: it plays on its own, and at the end a coral wall closes into the
keyhole of our "a" (social_frame.py). Pillow draws each piece once and ffmpeg moves them.
Sizes are for 720x1280; the words stay clear of the other apps' buttons (right) and caption (bottom)."""
import os
import re
from dataclasses import dataclass, field
from typing import Optional

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app.services import social_frame as frame
from app.services.social_text import BOLD, MEDIUM, SERIF, clean_lines, cut, load_font, with_dots, wrap, wrap_even

W, H = 720, 1280
FPS = 30
MOTTO = "Where secrets meet."
SITE, READ_REST = "anonixx.com", "Read the rest on anonixx.com"
NIGHT, WHITE, CORAL = (11, 15, 24), (255, 255, 255, 255), (255, 157, 140, 255)

LEFT, PAD = 64, 12              # PAD: room for the soft shadow around the words
STORY_WIDTH, TITLE_WIDTH = 572, 540
STORY_TOP, STORY_BOTTOM = 276, 930   # between the other app's tabs and its name and caption
BOTTOM, LABEL_GAP = 900, 56
HOOKS = ((62, 2), (54, 3), (46, 4))  # size, most lines
VOICE_HOOKS = ((62, 2), (54, 2), (46, 3))   # shorter, so the wave keeps its size
FADE = 0.4
END_SECONDS = 2.3
LOGO_TOP, LOGO_SECONDS = 190, 3.0   # a voice's corner logo
CLICK_AT = frame.LAND_FRAME / FPS - 0.03   # the lock clicks as the keyhole lands

_SENTENCE = re.compile(r"(?<=[.!?…])\s+")


@dataclass
class Layer:
    """One drawn piece, or a run of numbered pictures: where it sits and when it shows."""
    path: str
    x: float
    y: str                      # an ffmpeg expression in t
    start: Optional[float] = None
    fade: float = FADE
    end: Optional[float] = None
    run: bool = False


@dataclass
class Scene:
    layers: list[Layer] = field(default_factory=list)
    end_at: float = 0.0         # when the drop itself ends
    ending: float = END_SECONDS   # how long the end screen runs after it

    @property
    def seconds(self) -> float:
        return self.end_at + self.ending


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


def fit_hook(hook: str, sizes: tuple = HOOKS) -> tuple[int, list[str], str]:
    """(size, lines, words that didn't fit) for the biggest type that holds the first line."""
    for size, most in sizes:
        font = load_font(SERIF, size)
        lines = wrap(hook, font, STORY_WIDTH)
        if len(lines) <= most:
            return size, wrap_even(hook, font, STORY_WIDTH), ""
    return size, lines[:most], " ".join(lines[most:])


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
        lines = wrap(part, font, width - size)   # room for the dots of a cut sentence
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


def shade(strength: float) -> Image.Image:
    """Darkens the lower part of a voice's wall so the words read."""
    column = Image.new("L", (1, H))
    for y in range(H):
        column.putpixel((0, y), round(255 * strength * min(1.0, max(0.0, (y - H * 0.41) / (H * 0.27)))))
    img = Image.new("RGBA", (W, H), NIGHT + (0,))
    img.putalpha(column.resize((W, H)))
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


# ── The timeline ─────────────────────────────────────────────────
def _rise(y: float, start: float) -> str:
    return f"{y:.0f}+12*pow(1-clip((t-{start:.2f})/{FADE},0,1),3)"


class _Stage:
    """Collects a scene's pieces from back to front."""

    def __init__(self, work: str):
        self.work, self.scene = work, Scene()

    def add(self, img: Image.Image, x: float, y, **timing) -> None:
        path = os.path.join(self.work, f"layer{len(self.scene.layers)}.png")
        img.save(path, compress_level=1)
        self.scene.layers.append(Layer(path, x, str(y), **timing))

    def appear(self, img: Image.Image, y: float, at: float, x: float = LEFT - PAD) -> None:
        self.add(img, x, _rise(y, at), start=at)

    def run(self, pictures: str, at: float, **timing) -> None:
        self.scene.layers.append(Layer(pictures, 0, "0", start=at, run=True, **timing))

    def finish(self, ends: float) -> Scene:
        """Closes the scene with the ending."""
        self.scene.end_at = ends
        self.add(Image.new("RGBA", (W, H), NIGHT + (255,)), 0, 0, start=ends, fade=0.75)   # nothing shows in the closing keyhole
        self.run(frame.closing(MOTTO), ends)
        return self.scene

    def sign(self, ends: float) -> Scene:
        """Ends with the drop, our logo in the corner for its last moments."""
        self.scene.end_at, self.scene.ending = ends, 0.0
        self.add(frame.art("logo", 170), LEFT, LOGO_TOP, start=max(0.0, ends - LOGO_SECONDS), fade=0.5)
        return self.scene


def story_scene(text: str, work: str) -> Scene:
    """A written drop: the first line, then a sentence at a time."""
    hook, parts = split_story(text)
    stage = _Stage(work)
    if not hook:   # only emoji, which the fonts can't draw
        return stage.finish(2.0)
    size, lines, left_over = fit_hook(hook)
    parts = [left_over, *parts] if left_over else parts
    opening = words(lines, SERIF, size)
    stage.add(frame.art("confession", 178), LEFT, STORY_TOP - LABEL_GAP)
    stage.add(opening, LEFT - PAD, STORY_TOP)
    y, at = STORY_TOP + opening.height - 4, min(3.2, max(1.5, 0.5 + 0.26 * len(hook.split())))
    size, rows, more = fit_story(parts, round(STORY_BOTTOM - y), STORY_WIDTH, (36, 32))
    for row in rows:
        stage.appear(words(row, MEDIUM, size), y, at)
        y += text_height(size, len(row))
        at += _read_seconds(row)
    if more:
        stage.appear(words([READ_REST], BOLD, 38, CORAL), y + 10, at)
        at += 2.2
    return stage.finish(at + 0.4 if rows else at + 1.2)


def title(text: Optional[str], rest: Optional[str] = None) -> tuple[list[tuple[Image.Image, float, float]], float]:
    """A voice's label, first line, a little more, and where to hear the rest, as (picture, x, y), and where they start.
    rest is the line for a drop that was cut short."""
    hook, parts = split_story(text)
    size, lines, left_over = fit_hook(hook, VOICE_HOOKS) if hook else (0, [], "")
    more_words = " ".join([left_over, *parts] if left_over else parts)
    _, rows, more = fit_story([more_words], text_height(34, 2), TITLE_WIDTH, (34,)) if more_words else (34, [], False)
    if more:
        rows = [cut(wrap(more_words, load_font(MEDIUM, 34), TITLE_WIDTH), 2)]
    y, pieces = BOTTOM, []
    if rest or more:
        line = words([rest or READ_REST], BOLD, 28, CORAL)
        y -= line.height
        pieces.append((line, LEFT - PAD, y))
    if rows:
        body = words(rows[0], MEDIUM, 34)
        y -= body.height - 10
        pieces.append((body, LEFT - PAD, y))
    if hook:
        opening = words(lines, SERIF, size)
        y -= opening.height - 8
        pieces.append((opening, LEFT - PAD, y))
        y -= LABEL_GAP
        pieces.append((frame.art("confession", 178), LEFT, y))
    return pieces, y


def media_scene(seconds: float, work: str) -> Scene:
    """A video drop: nothing covers it until the ending."""
    return _Stage(work).finish(seconds)


def voice_scene(text: Optional[str], seconds: float, work: str, rest: Optional[str] = None) -> tuple[Scene, float]:
    """A voice drop with its title under the wave. Also returns where the title starts."""
    stage = _Stage(work)
    pieces, top = title(text, rest)
    stage.add(shade(0.45), 0, 0)
    for img, x, y in pieces:
        stage.add(img, x, round(y))
    return stage.sign(seconds), top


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


def inputs(scene: Scene) -> list[str]:
    """The scene's pictures as ffmpeg inputs, in order."""
    return [arg for layer in scene.layers for arg in ("-threads", "1", *(("-framerate", str(FPS)) if layer.run else ()), "-i", layer.path)]


def layers_graph(scene: Scene, first: int) -> str:
    """Lays the scene's pictures, from input number first, over [base].  -> [v]"""
    graph, last = "", "base"
    for i, layer in enumerate(scene.layers):
        chain = f"[{first + i}:v]format=yuva420p"
        if layer.run:
            chain += f",setpts=PTS-STARTPTS+{layer.start:.3f}/TB"
        elif layer.start is not None:
            # only the frames of the fade are made; the last one then stays on
            frames = round(layer.fade * FPS) + 1
            chain += f",loop={frames}:1,setpts=N/{FPS}/TB+{layer.start:.3f}/TB,fade=t=in:st={layer.start:.3f}:d={layer.fade:.3f}:alpha=1"
        when = [f"gte(t,{layer.start:.3f})"] if layer.start is not None else []
        when += [f"lt(t,{layer.end:.3f})"] if layer.end is not None else []
        window = f":enable='{'*'.join(when)}'" if when else ""
        graph += f"{chain}[p{i}];[{last}][p{i}]overlay=x={layer.x:.0f}:y='{layer.y}'{window}[o{i}];"
        last = f"o{i}"
    return graph + f"[{last}]format=yuv420p[v]"
