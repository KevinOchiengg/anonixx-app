"""A shared voice looks like the feed: same wall and wave as Web/lib/doodleWall.ts, and nothing overlaps."""
import json
import re
from pathlib import Path

import pytest

from app.services import social_motion as motion
from app.services import social_voice as voice

FEED = Path(__file__).resolve().parents[2] / "Web" / "lib" / "doodleWall.ts"

# What the website's buildWall() gives for these drops (safe set).
WALLS = {
    "6b0dcc01770ab9d0410c6590": ((255, 90, 134), [-1, 1], [-30, 3, 41, 13, 0.17], 171820, ["heart", "wine", "flame", "rose", "candle", "candle"]),
    "6a00000000000000000000ff": ((255, 99, 74), [-1, 1], [-24, -4, 40, 0, 0.15], 168288, ["lips", "heart", "flame", "heart", "heart", "candle"]),
    "voice": ((255, 99, 74), [1, -1], [-24, 1, 52, 20, 0.22], 170301, ["rose", "brokenBed", "wine", "lips", "rose", "rose"]),
}


@pytest.mark.parametrize("seed", WALLS)
def test_wall_is_the_one_in_the_feed(seed):
    rgb, flip, first, total, names = WALLS[seed]
    wall = voice.build_wall(seed)
    doodles = wall["doodles"]
    assert (wall["rgb"], wall["flip"], len(doodles)) == (rgb, flip, 128)
    assert [doodles[0][k] for k in "xysro"] == first
    assert sum(d["x"] * 3 + d["y"] + d["s"] * 7 + d["r"] * 11 for d in doodles) == total
    assert [d["icon"] for d in doodles[:6]] == names


def test_wave_is_the_one_in_the_feed():
    frame = voice.wave_frame("05k9zz8h3a0f7pq2mzx1", 1.23)[::9]
    assert frame == pytest.approx([0.03, 0.03, 0.03, 0.03, 0.6714637392, 0.0489274257, 0.03, 0.03, 0.03, 0.03])
    assert voice.wave_frame(None, 2.5)[::9][2:5] == pytest.approx([0.0318799922, 0.1831348335, 0.0860071664])
    assert [voice.wave_color(i) for i in (0, 10, 30, 43)] == [(255, 31, 107), (255, 57, 51), (255, 168, 26), (148, 208, 77)]


@pytest.mark.skipif(not FEED.exists(), reason="website code isn't here")
def test_drawings_match_the_feed():
    source = FEED.read_text(encoding="utf-8")
    art = json.loads((voice.ASSETS / "social" / "doodles.json").read_text(encoding="utf-8"))
    drawn = [p for paths in art["icons"].values() for p in paths] + [s["d"] for s in art["splashes"]]
    assert all(f'"{path}"' in source for path in drawn)
    explicit = set(re.findall(r'"(\w+)"', re.search(r"EXPLICIT = new Set\(\[(.*?)\]\)", source)[1]))
    names = set(re.findall(r"^  (\w+): \[$", source, re.M))
    assert explicit and not explicit & set(art["icons"]) and set(art["icons"]) == names - explicit


@pytest.mark.parametrize("text", [None, "Hi.", "I still drive past his house\nEvery Friday. The kitchen light is always on.", "word " * 150, "a" * 500])
@pytest.mark.parametrize("rest", [None, "Hear the rest on anonixx.com"])
def test_wave_and_title_never_meet(text, rest, tmp_path):
    scene, title_top = motion.voice_scene(text, 20, str(tmp_path), rest)
    top, height = voice.place_wave(title_top)
    assert height >= 200 and top + height + voice.TIME_H <= title_top
    reach = height / 2 * (1 - (43 - 21) / 43.5) ** 1.6   # tallest a bar beside the logo gets
    assert top + height / 2 - reach > motion.LOGO_TOP + 44


def test_frames_are_whole_and_light_up():
    frames = list(voice.wave_frames("zzzz" * 10, 2, 4, 20, 300))
    size = voice.WAVE_W * (300 + voice.TIME_H) * 4
    assert len(frames) == 40 and all(len(f) == size for f in frames)
    middle = 150 * voice.WAVE_W * 4
    assert frames[0][middle + 3] < 90 and frames[-1][middle + 3] == 255
