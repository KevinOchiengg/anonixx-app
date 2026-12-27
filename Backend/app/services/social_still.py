"""Still pictures in the Anonixx look: the title laid over a photo, and the square card of a drop's words.
A picture has no ending, so the logo and the motto sit on it. Sizes are for a 720-wide picture, drawn at SCALE."""
from dataclasses import dataclass
from typing import Optional

from PIL import Image, ImageFilter

from app.services import social_motion as motion
from app.services.social_text import BOLD, MEDIUM, SERIF, load_font, with_dots, wrap, wrap_even

SCALE = 1.5   # 720 wide becomes 1080
CARD_HOOKS = ((78, 3), (66, 4), (56, 5), (48, 6))   # size, most lines


@dataclass(frozen=True)
class Shape:
    height: int
    logo_top: int
    bottom: int   # where the last line ends


# "clean" leaves room for the other app's buttons; "post" is 4:5, the tallest photo Instagram takes.
SHAPES = {"clean": Shape(1280, 174, 900), "post": Shape(900, 44, 866), "card": Shape(720, 44, 686)}


def pixels(look: str) -> tuple[int, int]:
    return round(motion.W * SCALE), round(SHAPES[look].height * SCALE)


class _Sheet:
    """A see-through picture that takes 720-wide positions and draws them sharp."""

    def __init__(self, shape: Shape):
        self.shape = shape
        self.img = Image.new("RGBA", (round(motion.W * SCALE), round(shape.height * SCALE)), (0, 0, 0, 0))

    def art(self, name: str, width: int, y: float) -> None:
        self.img.alpha_composite(motion.art(name, round(width * SCALE)), (round(motion.LEFT * SCALE), round(y * SCALE)))

    def words(self, lines: list[str], font: str, size: float, y: float, fill=motion.WHITE) -> None:
        drawn = motion.words(lines, font, round(size * SCALE), fill)
        self.img.alpha_composite(drawn, (round(motion.LEFT * SCALE) - motion.PAD, round(y * SCALE)))

    def foot(self, line: str) -> float:
        """The motto over the address, at the bottom. Returns where they start."""
        self.words([line], BOLD, 28, self.shape.bottom - 44, motion.CORAL)
        self.words([motion.MOTTO], SERIF, 32, self.shape.bottom - 88)
        return self.shape.bottom - 88


def _tall(font: str, size: float, lines: int) -> float:
    return motion.line_step(font, size) * lines


def photo_frame(text: Optional[str], look: str, out: str) -> None:
    """The logo, title and motto as one see-through picture to lay over a photo."""
    sheet = _Sheet(SHAPES[look])
    sheet.img = motion.shade(0.72, 0.86, sheet.shape.height, sheet.shape.logo_top - 174).resize(sheet.img.size, Image.LANCZOS)
    sheet.art("logo", 178, sheet.shape.logo_top)
    hook, parts = motion.split_story(text)
    size, lines, small, left_over = motion.fit_hook(hook) if hook else (0, [], 1.0, "")
    parts = [left_over, *parts] if left_over else parts
    _, rows, more = motion.fit_story(parts, motion.text_height(34, 3), motion.TITLE_WIDTH, (34,)) if parts else (34, [], False)
    if more and not rows:
        rows = [[with_dots(wrap(parts[0], load_font(MEDIUM, 34), motion.TITLE_WIDTH)[0])]]

    y = sheet.foot(motion.READ_REST if more else motion.SITE) - 30
    body = [line for row in rows for line in row]
    if body:
        y -= _tall(MEDIUM, 34, len(body))
        sheet.words(body, MEDIUM, 34, y)
    if lines:
        y -= _tall(SERIF, size * small, len(lines)) + 10
        sheet.words(lines, SERIF, size * small, y)
        sheet.art("confession", 178, y - 56)
    sheet.img.save(out, compress_level=1)


def words_card(text: Optional[str], backdrop: Optional[Image.Image] = None) -> Image.Image:
    """A drop's words as a square card, over the night lights or a blurred picture."""
    sheet = _Sheet(SHAPES["card"])
    sheet.art("logo", 178, sheet.shape.logo_top)
    hook, parts = motion.split_story(text)
    hook = hook or "Someone dropped a confession."
    for size, most in CARD_HOOKS:
        font = load_font(SERIF, size)
        lines = wrap(hook, font, 630)
        if len(lines) <= most:
            lines = wrap_even(hook, font, 630)
            break
    else:
        parts, lines = [" ".join(lines[most:]), *parts], lines[:most]

    y, floor = 184 + _tall(SERIF, size, len(lines)) + 16, sheet.shape.bottom - 110
    _, rows, more = motion.fit_story(parts, round(floor - y) + 70, 620, (32,)) if parts else (32, [], False)
    sheet.art("confession", 178, 122)
    sheet.words(lines, SERIF, size, 184)
    for row in rows:
        if y + _tall(MEDIUM, 32, len(row)) > floor:
            more = True
            break
        sheet.words(row, MEDIUM, 32, y)
        y += _tall(MEDIUM, 32, len(row)) + 14
    sheet.foot(motion.READ_REST if more else motion.SITE)

    wall = motion.night_wall(sheet.img.size)
    if backdrop:
        photo = backdrop.convert("RGBA").resize(wall.size).filter(ImageFilter.GaussianBlur(33))
        wall = Image.blend(wall, photo, 0.5)
        wall.alpha_composite(Image.new("RGBA", wall.size, motion.NIGHT + (96,)))
    wall.alpha_composite(sheet.img)
    return wall.convert("RGB")
