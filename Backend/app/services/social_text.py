"""Fitting a drop's words onto a picture: fonts, cleaning, wrapping. Shared by the social looks."""
import re
from typing import Optional

from PIL import ImageFont

from app.services.audiogram import ASSETS, _EMOJI

SERIF, BOLD, MEDIUM = "Fraunces_600SemiBold_Italic.ttf", "DMSans_700Bold.ttf", "DMSans_500Medium.ttf"
_MARKS = re.compile(r"(?<!\w)([*_])(?=\S)(.+?)(?<=\S)\1(?!\w)")


def load_font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(ASSETS / "fonts" / name), size)


def clean_lines(text: Optional[str]) -> list[str]:
    """The drop's lines without emoji (the fonts have none) or *bold* / _italic_ marks."""
    lines = (" ".join(_MARKS.sub(r"\2", _EMOJI.sub("", line)).split()) for line in (text or "").splitlines())
    return [line for line in lines if line]


def wrap(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines, line = [], ""
    for word in text.split():
        while font.getlength(word) > width:   # a word longer than the line
            cut_at = next(i for i in range(1, len(word) + 1) if font.getlength(word[:i + 1]) > width)
            if line:
                lines.append(line)
                line = ""
            lines.append(word[:cut_at])
            word = word[cut_at:]
        trial = f"{line} {word}".strip()
        if font.getlength(trial) <= width:
            line = trial
        else:
            lines.append(line)
            line = word
    return lines + [line] if line else lines


def wrap_even(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    """Wraps into as few lines as wrap(), of similar length, so no word is left alone at the end."""
    best = wrap(text, font, width)
    if len(best) < 2:
        return best
    longest = max((font.getlength(word) for word in text.split()), default=0)
    for narrower in range(width - 10, width // 3, -10):
        if narrower < longest or len(lines := wrap(text, font, narrower)) > len(best):
            break
        best = lines
    return best


def with_dots(line: str) -> str:
    return line.rstrip(".,;:!?… ") + "…"


def cut(lines: list[str], limit: int) -> list[str]:
    return lines if len(lines) <= limit else lines[:limit - 1] + [with_dots(lines[limit - 1])]
