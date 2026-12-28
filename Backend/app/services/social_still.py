"""The square card of a drop's words. It has no ending, so the logo and motto sit on it.
Sizes are for a 720-wide picture, drawn at SCALE."""
from typing import Optional

from PIL import Image, ImageFilter

from app.services import social_frame, social_motion as motion
from app.services.social_text import BOLD, MEDIUM, SERIF, cut, load_font, wrap, wrap_even

SCALE = 1.5             # 720 wide becomes 1080
SIDE, WORDS_END = 720, 662
CARD_HOOKS = ((72, 2), (60, 3), (50, 4), (44, 5))   # size, most lines


class _Sheet:
    """A see-through picture that takes 720-wide positions and draws them sharp."""

    def __init__(self):
        self.img = Image.new("RGBA", (round(SIDE * SCALE),) * 2, (0, 0, 0, 0))

    def label(self, y: float) -> None:
        self.img.alpha_composite(social_frame.art("confession", round(178 * SCALE)), (round(motion.LEFT * SCALE), round(y * SCALE)))

    def words(self, lines: list[str], font: str, size: float, y: float, fill=motion.WHITE) -> None:
        drawn = motion.words(lines, font, round(size * SCALE), fill)
        self.img.alpha_composite(drawn, (round(motion.LEFT * SCALE) - motion.PAD, round(y * SCALE)))

    def foot(self, line: str) -> float:
        """The motto over the address, at the bottom. Returns where they start."""
        self.words([line], BOLD, 28, WORDS_END - 44, motion.CORAL)
        self.words([motion.MOTTO], SERIF, 32, WORDS_END - 88)
        return WORDS_END - 88

    def logo(self) -> None:
        logo = social_frame.art("logo", round(140 * SCALE))
        self.img.alpha_composite(logo, ((self.img.width - logo.width) // 2, round(48 * SCALE)))


def _tall(font: str, size: float, lines: int) -> float:
    return motion.line_step(font, size) * lines


def words_card(text: Optional[str], backdrop: Optional[Image.Image] = None) -> Image.Image:
    """A drop's words as a square card, over the night lights or a blurred picture."""
    sheet = _Sheet()
    sheet.logo()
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
    y, floor = 212 + _tall(SERIF, size, len(lines)) + 14, WORDS_END - 104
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
    picture.alpha_composite(sheet.img)
    return picture.convert("RGB")
