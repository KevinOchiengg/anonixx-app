"""The coral frame every shared drop wears: a wall of our doodles with a window, and the ending, where the wall closes
into the keyhole of our padlock "a". Sizes are for 720x1280."""
import os
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app.services.audiogram import ASSETS
from app.services.social_text import SERIF, load_font

W, H = 720, 1280
CORAL, NIGHT = (255, 99, 74), (11, 15, 24)
WINDOW = (40, 150, 680, 1250)          # the media shows here; X trims about 27 px off each side
RADIUS = 46
TAG = (234, 112, 252, 78)              # the logo's tag: x, y, width, height
ICON = (195, 325, 330)                 # the closing "a": x, y, size
ICON_HOLE = (ICON[0] + 0.47 * ICON[2], ICON[1] + 0.449 * ICON[2], 0.065 * ICON[2])
FPS = 30
MOVE_FRAMES = 18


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
    return mask.resize(size, Image.LANCZOS)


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


def _tag(img: Image.Image, scale: float, down: float = 0) -> None:
    """The logo on its night tag, hanging over the window's top edge."""
    x, y, w, h = (v * scale for v in TAG)
    y += down * scale
    img.paste(NIGHT + (255,), mask=_rounded(img.size, (x, y, x + w, y + h), h / 2))
    logo = art("logo", round(196 * scale))
    img.alpha_composite(logo, (round(x + (w - logo.width) / 2), round(y + (h - logo.height) / 2 - 3 * scale)))


def frame(height: int = H, bottom: float = WINDOW[3], scale: float = 1, top: float = WINDOW[1]) -> Image.Image:
    """The coral frame with its see-through window and the logo."""
    size = (round(W * scale), round(height * scale))
    box = [v * scale for v in (WINDOW[0], top, WINDOW[2], bottom)]
    out = _cut(wall(*size), _rounded(size, box, RADIUS * scale), 9 * scale)
    _tag(out, scale, top - WINDOW[1])
    return out


# ── The end: the keyhole closes into the "a" ─────────────────────
def closing(work: str) -> str:
    """Numbered pictures of the wall closing in until only the keyhole of the "a" is left."""
    moving, back = os.path.join(work, "out%02d.png"), wall(W, H)
    x1, y1, r1 = ICON_HOLE
    x0, y0, r0 = W / 2, H / 2 - 60, 900
    for i in range(MOVE_FRAMES):
        part = 1 - (1 - (i + 1) / MOVE_FRAMES) ** 2.2
        r = r0 * (r1 / r0) ** part
        near = (r0 - r) / (r0 - r1)
        hole = _keyhole((W, H), x0 + (x1 - x0) * near, y0 + (y1 - y0) * near, r)
        _cut(back, hole, 12).save(moving % i, compress_level=1)
    return moving


def end_card(motto: str, site: str, site_font: str) -> Image.Image:
    """The wall with our icon, logo and motto."""
    img = wall(W, H).convert("RGBA")
    x, y, size = ICON
    icon = art("icon", size)
    img.paste(icon, (x, y), _rounded((size, size), (0, 0, size, size), size * 0.24))
    box = (130, 700, 590, 868)
    img.paste(NIGHT + (255,), mask=_rounded((W, H), box, 44))
    logo, draw = art("logo", 270), ImageDraw.Draw(img)
    img.alpha_composite(logo, ((W - logo.width) // 2, 716))
    draw.text((W / 2, 798), motto, font=load_font(SERIF, 38), fill=(255, 255, 255), anchor="ma")
    draw.text((W / 2, 892), site, font=load_font(site_font, 38), fill=NIGHT, anchor="ma")
    return img
