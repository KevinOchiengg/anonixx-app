"""Still pictures in the shared look: a photo in the coral frame, and the square card of a drop's words.
A picture has no ending, so the motto sits on it. Sizes are for a 720-wide picture, drawn at SCALE."""
from dataclasses import dataclass
from typing import Optional

from PIL import Image, ImageFilter

from app.services import social_frame, social_motion as motion
from app.services.social_text import BOLD, MEDIUM, SERIF, cut, load_font, wrap, wrap_even

SCALE = 1.5   # 720 wide becomes 1080
CARD_HOOKS = ((72, 2), (60, 3), (50, 4), (44, 5))   # size, most lines


@dataclass(frozen=True)
class Shape:
    height: int
    top: int            # the window in the frame
    bottom: int
    words_end: int      # where the last line ends


# "clean" leaves room for the other app's buttons; "post" is 4:5, the tallest photo Instagram takes.
SHAPES = {"clean": Shape(1280, 150, 1250, 900), "post": Shape(900, 104, 868, 838), "card": Shape(720, 98, 686, 662)}


def pixels(look: str) -> tuple[int, int]:
    return round(motion.W * SCALE), round(SHAPES[look].height * SCALE)


class _Sheet:
    """A see-through picture that takes 720-wide positions and draws them sharp."""

    def __init__(self, shape: Shape):
        self.shape = shape
        self.img = Image.new("RGBA", (round(motion.W * SCALE), round(shape.height * SCALE)), (0, 0, 0, 0))

    def label(self, y: float) -> None:
        self.img.alpha_composite(social_frame.art("confession", round(178 * SCALE)), (round(motion.LEFT * SCALE), round(y * SCALE)))

    def words(self, lines: list[str], font: str, size: float, y: float, fill=motion.WHITE) -> None:
        drawn = motion.words(lines, font, round(size * SCALE), fill)
        self.img.alpha_composite(drawn, (round(motion.LEFT * SCALE) - motion.PAD, round(y * SCALE)))

    def foot(self, line: str) -> float:
        """The motto over the address, at the bottom. Returns where they start."""
        end = self.shape.words_end
        self.words([line], BOLD, 28, end - 44, motion.CORAL)
        self.words([motion.MOTTO], SERIF, 32, end - 88)
        return end - 88

    def framed(self) -> Image.Image:
        self.img.alpha_composite(social_frame.frame(self.shape.height, self.shape.bottom, SCALE, self.shape.top))
        return self.img


def _tall(font: str, size: float, lines: int) -> float:
    return motion.line_step(font, size) * lines


def photo_frame(text: Optional[str], look: str, out: str) -> None:
    """The coral frame, title and motto as one see-through picture to lay over a photo."""
    sheet = _Sheet(SHAPES[look])
    sheet.img = motion.shade(0.88, sheet.shape.height).resize(sheet.img.size, Image.LANCZOS)
    hook, parts = motion.split_story(text)
    size, lines, left_over = motion.fit_hook(hook) if hook else (0, [], "")
    body = wrap(" ".join([left_over, *parts]), load_font(MEDIUM, 34), motion.TITLE_WIDTH)
    y = sheet.foot(motion.READ_REST if len(body) > 2 else motion.SITE) - 26
    if body:
        body = cut(body, 2)
        y -= _tall(MEDIUM, 34, len(body))
        sheet.words(body, MEDIUM, 34, y)
    if lines:
        y -= _tall(SERIF, size, len(lines)) + 8
        sheet.words(lines, SERIF, size, y)
        sheet.label(y - 50)
    sheet.framed().save(out, compress_level=1)


def words_card(text: Optional[str], backdrop: Optional[Image.Image] = None) -> Image.Image:
    """A drop's words as a square card, over the night lights or a blurred picture."""
    sheet = _Sheet(SHAPES["card"])
    hook, parts = motion.split_story(text)
    hook = hook or "Someone dropped a confession."
    for size, most in CARD_HOOKS:
        font = load_font(SERIF, size)
        lines = wrap(hook, font, motion.STORY_WIDTH)
        if len(lines) <= most:
            lines = wrap_even(hook, font, motion.STORY_WIDTH)
            break
    else:
        parts, lines = [" ".join(lines[most:]), *parts], lines[:most]

    sheet.label(158)
    sheet.words(lines, SERIF, size, 212)
    y, floor = 212 + _tall(SERIF, size, len(lines)) + 14, sheet.shape.words_end - 104
    body = wrap(" ".join(parts), load_font(MEDIUM, 32), motion.STORY_WIDTH)
    room = max(0, int((floor - y) // _tall(MEDIUM, 32, 1)))
    if body and room:
        sheet.words(cut(body, room), MEDIUM, 32, y)
    sheet.foot(motion.READ_REST if len(body) > room else motion.SITE)

    picture = motion.night_wall(sheet.img.size)
    if backdrop:
        photo = backdrop.convert("RGBA").resize(picture.size).filter(ImageFilter.GaussianBlur(33))
        picture = Image.blend(picture, photo, 0.5)
        picture.alpha_composite(Image.new("RGBA", picture.size, motion.NIGHT + (96,)))
    picture.alpha_composite(sheet.framed())
    return picture.convert("RGB")
