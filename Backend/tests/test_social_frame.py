"""The coral frame: the window while it plays, and the closing "a"."""
import pytest
from PIL import Image

from app.services import social_file, social_frame as frame, social_motion as motion, social_still

HOOKS = ["Hi.", "I still wear his hoodie.", "word " * 80, "a" * 300]


def test_the_media_sits_in_the_window():
    assert social_file.AREA["clean"] == tuple(round(v * 1.5) for v in frame.WINDOW)
    post = social_still.SHAPES["post"]
    assert social_file.AREA["post"] == (60, post.top * 1.5, 1020, post.bottom * 1.5)


def test_the_window_is_clear_and_the_wall_is_solid():
    see_through = frame.frame().getchannel("A")
    assert see_through.getpixel((360, 700)) == 0
    assert min(see_through.crop((0, 0, frame.W, 140)).getextrema()) >= 250
    assert min(see_through.crop((0, 200, 38, 1200)).getextrema()) >= 250


def test_the_keyhole_closes_into_the_one_in_the_a(tmp_path):
    moving = frame.closing(str(tmp_path))
    with Image.open(moving % (frame.MOVE_FRAMES - 1)) as last:
        hole = last.getchannel("A").point(lambda v: 255 if v < 200 else 0).getbbox()
    x, y, size = frame.ICON
    centre = (x + 0.47 * size, y + 0.449 * size)
    card = frame.end_card(motion.MOTTO, motion.SITE, motion.BOLD).convert("RGB")
    assert abs((hole[0] + hole[2]) / 2 - centre[0]) <= 3
    assert hole[1] < centre[1] < hole[3]
    assert max(card.getpixel((round(centre[0]), round(centre[1])))) < 60        # the keyhole
    assert card.getpixel((round(centre[0] - 0.13 * size), round(centre[1])))[0] > 200   # the coral around it


@pytest.mark.parametrize("text", [None, "", "\U0001F92B", *HOOKS])
def test_every_scene_starts_with_its_words_and_closes(text, tmp_path, plain_keyhole):
    scenes = [motion.media_scene(text, 6.0, str(tmp_path))[0]]
    scenes += [motion.story_scene(text, str(tmp_path))] if text else []
    for scene in scenes:
        (closing,) = [layer for layer in scene.layers if layer.run]
        assert 1.5 <= closing.start == scene.end_at < scene.seconds
        assert text not in HOOKS or sum(layer.start is None for layer in scene.layers) >= 3   # words from the first frame
