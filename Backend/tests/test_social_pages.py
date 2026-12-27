"""What our Facebook and Instagram pages get: the drop in the Anonixx look, and the card when that can't be made."""
import asyncio

import pytest
from PIL import Image

from app.services import card_generator, social_file, social_still
from tests.test_social_publishing import OK, FakePage, _tick, setup  # noqa: F401

LONG = "I told everyone I was fine and then I sat in the car for an hour because the song came on. " * 9
WORDS = [None, "", "\U0001F92B", "Short.", "I still wear his hoodie.\nMy husband thinks it's mine.", LONG, "a" * 900]


class Page(FakePage):
    async def post_image(self, image_url=None, on_send=None, **_):
        self.sent = ("image", image_url)
        return await self._post(on_send)

    async def post_video(self, video_url=None, on_send=None, **_):
        self.sent = ("video", video_url)
        return await self._post(on_send)


def _post(setup, monkeypatch, drop, entry=None, urls=("https://example.com/new",)):  # noqa: F811
    asked = {}

    async def ensure(db, made_from, look):
        asked.update(look=look, media=made_from.get("media_type"), url=made_from.get("media_url"))
        return list(urls) if urls else None

    monkeypatch.setattr(social_file, "ensure", ensure)
    page = Page(OK)
    worker, db, doc = setup(entry, facebook=page)
    db["drops"].docs[0].update(drop)
    asyncio.run(_tick(worker))
    assert doc["status"] == "posted"
    return page.sent, asked


@pytest.mark.parametrize("media, kind, look", [(None, "video", "clean"), ("voice", "video", "clean"), ("video", "video", "clean"), ("image", "image", "post")])
def test_pages_get_the_new_look(setup, monkeypatch, media, kind, look):  # noqa: F811
    drop = {"media_type": media, "media_url": "https://example.com/m", "is_admin_drop": True, "media_review": "safe"}
    sent, asked = _post(setup, monkeypatch, drop, {"media_type": media or "text"})
    assert sent == (kind, "https://example.com/new") and asked["look"] == look


def test_media_that_isnt_cleared_never_goes_out(setup, monkeypatch):  # noqa: F811
    drop = {"media_type": "video", "media_url": "https://example.com/m", "publisher_opt_in": True, "sensitivity": None, "media_review": "pending"}
    monkeypatch.setattr("app.services.share_file.shareable", lambda *a: False)
    _, asked = _post(setup, monkeypatch, drop, {"media_type": "video"})
    assert asked["media"] is None and asked["url"] is None


def test_the_card_goes_out_when_the_video_cant_be_made(setup, monkeypatch):  # noqa: F811
    sent, _ = _post(setup, monkeypatch, {}, urls=None)
    assert sent == ("image", "https://example.com/card.jpg")


@pytest.mark.parametrize("look", ["clean", "post"])
def test_photo_frame_fits_and_leaves_the_photo_clear(look, tmp_path):
    out = tmp_path / "f.png"
    social_still.photo_frame(look, str(out))
    with Image.open(out) as img:
        assert img.size == social_still.pixels(look) == (1080, social_file.HEIGHTS[look])
        _, top, _, bottom = social_file.AREA[look]
        assert img.getchannel("A").crop((110, top + 130, 970, bottom - 60)).getextrema() == (0, 0)


@pytest.mark.parametrize("text", WORDS)
def test_words_never_reach_the_motto(text, monkeypatch):
    rows = []
    real = social_still._Sheet.words

    def spy(self, lines, font, size, y, *args, **kw):
        rows.append((y, y + social_still._tall(font, size, len(lines)), lines))
        return real(self, lines, font, size, y, *args, **kw)

    monkeypatch.setattr(social_still._Sheet, "words", spy)
    assert social_still.words_card(text).size == (1080, 1080)
    motto = next(top for top, _, lines in rows if lines == [social_still.motion.MOTTO])
    assert all(bottom <= motto for top, bottom, _ in rows if top < motto)


def test_older_cards_are_made_again():
    base = "https://example.com/anonixx/drop_teasers/abc"
    assert not card_generator.is_current(None) and not card_generator.is_current(f"{base}.jpg")
    assert card_generator.is_current(f"{base}-v{card_generator.VERSION}.jpg")
    assert card_generator.is_current("https://example.com/photo.jpg")
