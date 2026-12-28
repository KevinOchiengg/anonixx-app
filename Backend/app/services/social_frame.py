"""The ending every shared drop gets: a wall of our doodles closes into the keyhole of our padlock "a".
Sizes are for 720x1280."""
import os
import tempfile
import threading
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app.services.audiogram import ASSETS
from app.services.social_text import SERIF, load_font

W, H = 720, 1280
NIGHT = (11, 15, 24)
WALL, RADIUS = (34, 104, 686, 1252), 40   # where the coral wall settles; X trims about 28 px off each side
WALL_FRAMES = 12                       # how long it takes to get there from the full screen
ICON = (250, 425, 220)                 # the closing "a": x, y, size
ICON_HOLE = (ICON[0] + 0.47 * ICON[2], ICON[1] + 0.449 * ICON[2], 0.065 * ICON[2])
CARD = (190, 675, 530, 803)            # the box with our name and motto
LAND_FRAME, CLOSING_FRAMES = 29, 40    # at 30 a second: when the keyhole lands, and when the card is complete


@lru_cache(maxsize=1)
def _wall() -> Image.Image:
    with Image.open(ASSETS / "social" / "coral_wall.jpg") as img:
        return img.convert("RGB")


def wall(width: int, height: int) -> Image.Image:
    """The coral doodle wall, cut to this shape from its top."""
    full = _wall()
    return full.resize((width, height), Image.LANCZOS, box=(0, 0, full.width, full.width * height / width))


def _mask(size: tuple[int, int], draw_on, fine: int = 2) -> Image.Image:
    mask = Image.new("L", (size[0] * fine, size[1] * fine), 0)
    draw_on(ImageDraw.Draw(mask), fine)
    return mask.reduce(fine)


def _rounded(size: tuple[int, int], box: tuple[float, ...], radius: float) -> Image.Image:
    return _mask(size, lambda d, k: d.rounded_rectangle([v * k for v in box], radius * k, fill=255))


def _keyhole(size: tuple[int, int], x: float, y: float, r: float) -> Image.Image:
    def shape(d, k):
        d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=255)
        d.polygon([(px * k, py * k) for px, py in (
            (x - 0.42 * r, y + 0.7 * r), (x + 0.42 * r, y + 0.7 * r), (x + 0.62 * r, y + 2.6 * r), (x - 0.62 * r, y + 2.6 * r))], fill=255)
    return _mask(size, shape)


def _cut(img: Image.Image, hole: Image.Image, depth: float) -> Image.Image:
    """The picture with a hole in it, and a soft shadow falling through the hole's edge."""
    solid = ImageChops.invert(hole)
    shadow = solid.filter(ImageFilter.GaussianBlur(depth)).point(lambda v: round(v * 0.75))
    out = Image.new("RGBA", img.size, NIGHT + (0,))
    out.paste(img, mask=solid)
    out.putalpha(ImageChops.lighter(solid, shadow))
    return out


def art(name: str, width: int) -> Image.Image:
    with Image.open(ASSETS / "social" / f"{name}.png") as img:
        return img.convert("RGBA").resize((width, round(img.height * width / img.width / 2) * 2), Image.LANCZOS)


# ── The end: the keyhole closes and turns out to be the one in the "a" ──
def _part(now: float, start: float, length: float) -> float:
    return min(1.0, max(0.0, (now - start) / length))


def _faded(img: Image.Image, strength: float) -> Image.Image:
    out = img.copy()
    out.putalpha(img.getchannel("A").point(lambda v: round(v * strength)))
    return out


def _card(motto: str) -> tuple[Image.Image, Image.Image]:
    """The box with our name, and the motto that follows it."""
    name, words = Image.new("RGBA", (W, H), NIGHT + (0,)), Image.new("RGBA", (W, H), (255, 255, 255, 0))
    name.paste(NIGHT + (255,), mask=_rounded((W, H), CARD, 36))
    logo = art("logo", 190)
    name.alpha_composite(logo, ((W - logo.width) // 2, CARD[1] + 13))
    ImageDraw.Draw(words).text((W / 2, CARD[1] + 72), motto, font=load_font(SERIF, 30), fill=(255, 255, 255), anchor="ma")
    return name, words


def draw_closing(work: str, motto: str) -> str:
    """Numbered pictures of the coral wall closing over the drop. The icon hangs on the keyhole, so they shrink and
    land together; the last picture is the closing card."""
    pictures = os.path.join(work, "end%02d.png")
    back, icon = wall(W, H), art("icon", ICON[2] * 2).convert("RGB")
    pieces = tuple(zip(_card(motto), (26, 31)))      # each with the frame it starts on
    (x, y, size), (x1, y1, r1), (x0, y0, r0) = ICON, ICON_HOLE, (W / 2, H / 2, 720)
    for i in range(CLOSING_FRAMES):
        moved = 1 - (1 - min(1, (i + 1) / LAND_FRAME) ** 1.5) ** 1.5
        r = r0 * (r1 / r0) ** moved
        near = (r0 - r) / (r0 - r1)
        hole_x, hole_y = x0 + (x1 - x0) * near, y0 + (y1 - y0) * near
        img = back.convert("RGBA")
        shown = _part(i, LAND_FRAME - 8, 8)
        if shown:
            zoom = r / r1
            side = round(size * zoom)
            strength = shown * shown * (3 - 2 * shown)
            mask = _rounded((side, side), (0, 0, side, side), side * 0.24).point(lambda v: round(v * strength))
            img.paste(icon.resize((side, side), Image.LANCZOS), (round(hole_x - (x1 - x) * zoom), round(hole_y - (y1 - y) * zoom)), mask)
        for piece, start in pieces:
            risen = 1 - (1 - _part(i, start, 7)) ** 3
            if risen:
                img.alpha_composite(_faded(piece, risen), (0, round(6 * (1 - risen))))
        img = _cut(img.convert("RGB"), _keyhole((W, H), hole_x, hole_y, r), 12)
        settled = 1 - (1 - _part(i, 0, WALL_FRAMES)) ** 3
        edge = [a + (b - a) * settled for a, b in zip((0, 0, W, H), WALL)]
        img.paste(NIGHT + (255,), mask=ImageChops.invert(_rounded((W, H), edge, RADIUS * settled)))
        img.save(pictures % i, compress_level=1)
    return pictures


_drawing = threading.Lock()
_drawn: dict[str, str] = {}


def closing(motto: str) -> str:
    """The ending is the same for every drop, so it is drawn once and kept while the server runs."""
    with _drawing:
        if motto not in _drawn or not os.path.exists(_drawn[motto] % (CLOSING_FRAMES - 1)):
            _drawn[motto] = draw_closing(tempfile.mkdtemp(prefix="social-ending-"), motto)
        return _drawn[motto]
