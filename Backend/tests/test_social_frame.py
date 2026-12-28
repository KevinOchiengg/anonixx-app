"""The coral border while a drop plays, and the closing "a"."""
import pytest
from PIL import Image

from app.services import social_file, social_frame as frame, social_motion as motion, social_still

HOOKS = ["Hi.", "I still wear his hoodie.", "word " * 80, "a" * 300]


def test_the_media_sits_in_the_window():
    assert social_file.AREA["clean"] == tuple(round(v * 1.5) for v in frame.WINDOW)
    post = social_still.SHAPES["post"]
    assert social_file.AREA["post"] == (frame.WINDOW[0] * 1.5, post.top * 1.5, frame.WINDOW[2] * 1.5, post.bottom * 1.5)


def test_a_thin_coral_line_around_a_clear_window():
    img = frame.frame()
    left, top, right, bottom = frame.WINDOW
    for x, y in ((left + 1, 700), (right - 2, 700), (360, bottom - 2), (150, top + 1)):
        *colour, solid = img.getpixel((x, y))
        assert tuple(colour) == frame.CORAL and solid >= 250
    assert img.getpixel((left + frame.LINE + 2, 700))[3] == img.getpixel((360, 700))[3] == 0
    assert img.getpixel((left - 4, 700)) == img.getpixel((360, 20)) == frame.NIGHT + (255,)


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
    scenes = [motion.voice_scene(text, 6.0, str(tmp_path))[0]]
    scenes += [motion.story_scene(text, str(tmp_path))] if text else []
    for scene in scenes:
        (closing,) = [layer for layer in scene.layers if layer.run]
        assert 1.5 <= closing.start == scene.end_at < scene.seconds
        assert text not in HOOKS or sum(layer.start is None for layer in scene.layers) >= 3   # words from the first frame


def test_a_mono_voice_keeps_its_volume():
    assert social_file._DOUBLED in social_file._sound(1, 1, 5, 9.0).split("[own]")[0]
    assert social_file._STEREO in social_file._sound(1, 2, 5, 9.0).split("[own]")[0]
    assert "anullsrc" in social_file._sound(0, 0, 5, 9.0)
