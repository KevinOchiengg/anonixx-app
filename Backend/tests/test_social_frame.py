"""A shared drop fills the screen, then closes into the "a"."""
import asyncio

import pytest
from PIL import Image

from app.services import social_file, social_frame as frame, social_motion as motion

HOOKS = ["Hi.", "I still wear his hoodie.", "word " * 80, "a" * 300]


def test_the_media_fills_the_picture():
    for look in ("clean", "post"):
        assert social_file.AREA[look] == (0, 0, 1080, social_file.HEIGHTS[look])


def test_the_wall_slides_in_from_the_full_screen(tmp_path):
    pictures = frame.draw_closing(str(tmp_path), motion.MOTTO)
    edges = []
    for i in range(frame.WALL_FRAMES + 1):
        with Image.open(pictures % i) as img:
            assert img.size == (frame.W, frame.H)
            night = [x for x in range(60) if img.getpixel((x, 1200)) == frame.NIGHT + (255,)]
            edges.append(len(night))
    assert edges == sorted(edges) and edges[0] < 12 and edges[-1] == frame.WALL[0]


def test_the_keyhole_lands_in_the_a_and_never_jumps(tmp_path):
    pictures = frame.draw_closing(str(tmp_path), motion.MOTTO)
    x, y, _ = frame.ICON_HOLE
    tops = []
    for i in range(frame.LAND_FRAME - 3, frame.CLOSING_FRAMES):
        with Image.open(pictures % i) as img:
            hole = img.getchannel("A").point(lambda v: 255 if v < 200 else 0).getbbox()
            assert abs((hole[0] + hole[2]) / 2 - x) <= 3 and hole[1] < y < hole[3]
            assert img.getpixel((36, 106)) == frame.NIGHT + (255,)   # rounded corners
        tops.append(hole[1])
    assert all(abs(a - b) <= 3 for a, b in zip(tops, tops[1:])) and len(set(tops[3:])) == 1
    with Image.open(pictures % (frame.CLOSING_FRAMES - 1)) as last:
        card = last.convert("RGB")
    assert card.getpixel((round(x - 0.13 * frame.ICON[2]), round(y)))[0] > 200                  # the "a"
    assert max(card.getpixel((frame.ICON[0] + 12, round(y)))) < 60                              # its square
    assert max(card.crop((200, 745, 520, 790)).convert("L").getextrema()) > 240                 # the motto


def test_the_ending_is_drawn_once(tmp_path, monkeypatch):
    calls = []

    def draw(work, motto):
        calls.append(motto)
        (tmp_path / "end39.png").touch()
        return str(tmp_path / "end%02d.png")

    monkeypatch.setattr(frame, "_drawn", {})
    monkeypatch.setattr(frame, "draw_closing", draw)
    assert frame.closing("m") == frame.closing("m") and len(calls) == 1


@pytest.mark.parametrize("text", [None, "", "\U0001F92B", *HOOKS])
def test_every_scene_starts_with_its_words_and_closes(text, tmp_path, plain_keyhole):
    voice = motion.voice_scene(text, 6.0, str(tmp_path))[0]
    assert voice.seconds == 6.0 and not any(layer.run for layer in voice.layers)
    assert [layer.start for layer in voice.layers if layer.start is not None] == [3.0]   # the corner logo
    story = [motion.story_scene(text, str(tmp_path))] if text else []
    for scene in story:
        (closing,) = [layer for layer in scene.layers if layer.run]
        assert 1.5 <= closing.start == scene.end_at < scene.seconds
    for scene in [voice, *story]:
        assert text not in HOOKS or sum(layer.start is None for layer in scene.layers) >= 2   # words from the first frame


def test_a_mono_voice_keeps_its_volume():
    assert social_file._DOUBLED in social_file._sound(1, 1, 5, 9.0).split("[own]")[0]
    assert social_file._STEREO in social_file._sound(1, 2, 5, 9.0).split("[own]")[0]
    assert "anullsrc" in social_file._sound(0, 0, 5, 9.0)
    assert "[own]" not in social_file._sound(1, 1, None, 9.0)   # a voice has no lock sound


@pytest.mark.parametrize("length, sound, ends", [(6.0, 2, False), (14.9, 0, False), (15.0, 2, True), (80.0, 1, True)])
def test_only_longer_videos_get_the_ending(length, sound, ends, tmp_path, monkeypatch, plain_keyhole):
    asked = []

    async def probe(_):
        return length, 30.0, sound

    async def run(args, frames=None):
        asked.append(args)
        return True

    monkeypatch.setattr(social_file, "_probe", probe)
    monkeypatch.setattr(social_file, "_run", run)
    assert asyncio.run(social_file._clean_media({}, "in.mp4", str(tmp_path), "out.mp4"))
    (args,) = asked
    seconds = float(args[len(args) - 1 - args[::-1].index("-t") + 1])
    assert (social_file._CLICK[1] in args) == ends
    assert seconds == pytest.approx(min(length, social_file.MAX_CLEAN_SECONDS) + (motion.END_SECONDS if ends else 0))
    assert ends or args[args.index("-map", args.index("-map") + 1) + 1] == ("0:a:0" if sound else "1:a")   # never without sound
