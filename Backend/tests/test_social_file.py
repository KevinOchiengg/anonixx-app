"""Sharing drops on other apps: titles and screens fit, the right drops are blocked, and Telegram posts once
and only by hand. Nothing here touches the network."""

import asyncio

import httpx
import pytest
from PIL import Image


from app.api.v1 import publisher as api
from app.config import settings
from app.services import social_file
from app.services import social_motion as motion
from app.services import telegram_publisher as tg_module
from app.services.social_post import PublishUnconfirmed
from app.services.telegram_publisher import CAPTION_LIMIT, TelegramPublisher, build_text
from tests.test_social_publishing import NOW, OK, FakePage, _tick, setup  # noqa: F401

LINK = "https://anonixx.com/s/ab2c"


# ── Words on the home screen ─────────────────────────────────────
TEXTS = ["One line", "Head\nbody", "long words " * 60, "x" * 400, "🛏️", None]


@pytest.mark.parametrize("text", TEXTS)
def test_title_stays_inside_the_frame(text):
    rows = social_file._title(text)
    assert all(font.getlength(words) <= social_file.TITLE_WIDTH + 40 for words, font, _ in rows)
    assert sum(r[2] for r in rows) <= 480


def test_long_confession_is_split_into_screens_that_fit():
    text = "\n".join(f"{n} is a line somebody wrote late at night and never sent." for n in range(80))
    pages = social_file._pages(text)
    top, bottom = social_file.READ_AREA
    assert len(pages) == social_file.MAX_PAGES
    assert all(sum(r[2] for r in page) <= bottom - top - 110 for page in pages)
    assert [r[0] for r in pages[-1] if r[0]][-1].endswith("…")


def test_nothing_is_lost_between_screens():
    words = " ".join(f"word{n}" for n in range(150))
    pages = social_file._pages(words)
    assert len(pages) > 1
    assert " ".join(r[0] for page in pages for r in page if r[0]) == words


# ── The moving look ──────────────────────────────────────────────
def _boxes(scene):
    """(left, top, right, bottom) of every piece that rests on screen, without the full-size ones."""
    for layer in scene.layers:
        if layer.run:
            continue
        with Image.open(layer.path) as img:
            if img.size == (motion.W, motion.H) or (layer.start or 0) >= scene.end_at:
                continue
            clip = lambda v, low, high: min(max(v, low), high)
            known = {"clip": clip, "pow": pow, "t": scene.end_at, "__builtins__": {}}
            y = eval(layer.y, known)
            yield layer.x, y, layer.x + img.width, y + img.height


@pytest.mark.parametrize("text", [t for t in TEXTS if t] + ["One. Two is longer than that. " * 30, "First line\n" + "Another short line.\n" * 40])
def test_everything_stays_clear_of_the_other_apps_buttons(text, tmp_path, plain_keyhole):
    (tmp_path / "voice").mkdir()
    for name, scene in (("story", motion.story_scene(text, str(tmp_path))), ("voice", motion.voice_scene(text, 12.0, str(tmp_path / "voice"))[0])):
        for left, top, right, bottom in _boxes(scene):
            assert left >= 0 and top >= 190, (name, text[:20])
            assert right <= 660 and bottom <= motion.BOTTOM + 30, (name, text[:20], right, bottom)


def test_nothing_covers_a_video(tmp_path, plain_keyhole):
    scene = motion.media_scene(12.0, str(tmp_path))
    (only,) = [layer for layer in scene.layers if layer.start is None]
    with Image.open(only.path) as img:   # the frame, clear all the way down the window
        assert img.getchannel("A").crop((70, 230, 650, 1210)).getextrema() == (0, 0)
    assert all(layer.start >= 12.0 for layer in scene.layers if layer is not only)


def test_short_confession_is_told_in_full():
    hook, parts = motion.split_story("I still wear his hoodie.\nMy husband thinks it's mine. He asked.")
    assert (hook, parts) == ("I still wear his hoodie.", ["My husband thinks it's mine.", "He asked."])
    _, rows, more = motion.fit_story(parts, 400, 590, (36, 32))
    assert [" ".join(r) for r in rows] == parts and not more


def test_long_confession_stops_and_says_so():
    _, rows, more = motion.fit_story(["A sentence that takes some room to say."] * 30, 400, 590, (36, 32))
    assert more and 0 < len(rows) < 30


def test_a_long_opening_keeps_every_word():
    text = " ".join(f"word{n}" for n in range(60))
    _, lines, left_over = motion.fit_hook(text)
    assert " ".join([*lines, left_over]) == text


def test_edited_drop_gets_new_files():
    drop = {"_id": 1, "confession": "before"}
    drop["social_files"] = {"clean": {"sig": social_file._signature(drop, "clean"), "urls": ["a"]}}
    assert social_file.ready(drop, "clean") == ["a"]
    assert social_file.ready(drop, "home") is None
    assert social_file.ready({**drop, "confession": "after"}, "clean") is None


# ── What may be shared ───────────────────────────────────────────
@pytest.mark.parametrize("drop, allowed", [
    ({"confession": "words"}, True),
    ({"confession": "words", "sensitivity": "mature"}, True),
    ({"media_type": "video", "media_url": "u", "is_admin_drop": True, "sensitivity": "mature"}, True),
    ({"media_type": "voice", "media_url": "u"}, True),
    ({"media_type": "video", "media_url": "u"}, False),
    ({"media_type": "image", "media_url": "u", "publisher_opt_in": True, "media_review": "pending"}, False),
    ({"confession": "words", "kind": "hookup"}, False),
    ({"media_type": "voice", "media_url": "u", "kind": "hookup"}, False),
    ({"confession": "words", "moderation_status": "hidden"}, False),
    ({"confession": "words", "is_active": False}, False),
    ({"media_type": "video", "media_url": "u", "is_admin_drop": True, "paywall": {"price": 5}}, False),
    ({"confession": "  "}, False),
])
def test_what_can_be_shared_by_hand(drop, allowed):
    assert (api._blocked_by_hand(drop) is None) == allowed


def test_i_posted_it_can_be_marked_and_taken_off(setup):  # noqa: F811
    went = {"x": {"status": "posted"}, "telegram": {"status": "unconfirmed"}}
    _, db, doc = setup({"platforms": went, "processed_at": NOW})

    def mark(app, posted=True):
        body = api.HandPostBody(app=app, posted=posted)
        return asyncio.run(api.mark_hand_post(doc["drop_id"], body, db=db, _="admin"))["posted"]

    assert set(asyncio.run(api.hand_posts(doc["drop_id"], db=db, _="admin"))["posted"]) == {"x"}
    marked = mark("tiktok")
    assert marked["tiktok"]["by_hand"] and not marked["x"]["by_hand"]
    assert set(mark("tiktok", False)) == {"x"}


# ── Telegram ─────────────────────────────────────────────────────
def test_caption_keeps_the_link():
    assert build_text("hi", LINK) == f"hi\n\n{LINK}"
    long = build_text("a" * 3000, LINK)
    assert len(long) <= CAPTION_LIMIT and long.endswith(f"…\n\n{LINK}")


def test_automatic_posts_never_go_to_telegram(setup):  # noqa: F811
    x, telegram = FakePage(OK), FakePage(OK)
    worker, _, doc = setup(x=x, telegram=telegram)
    worker._call_x = lambda *a: x._post(a[-1])
    asyncio.run(_tick(worker))
    assert (x.calls, telegram.calls) == (1, 0) and doc["status"] == "posted"


def test_telegram_post_by_hand(setup, monkeypatch):  # noqa: F811
    sent = {}

    class Channel(FakePage):
        async def post(self, urls, kind, confession, link, on_send=None):
            sent.update(urls=urls, kind=kind, link=link)
            return await self._post(on_send)

    async def ensure(db, drop, look):
        assert look == "clean"
        return ["https://example.com/a.mp4"]

    monkeypatch.setattr(social_file, "ensure", ensure)
    channel = Channel(OK)
    worker, _, doc = setup({"manual": True, "only": ["telegram"]}, telegram=channel)
    asyncio.run(_tick(worker))
    assert doc["status"] == "posted" and channel.calls == 1
    assert sent["kind"] == "video" and sent["link"].startswith("https://anonixx.com/s/")


@pytest.fixture
def telegram(monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "123:secret")
    monkeypatch.setattr(settings, "TELEGRAM_CHANNEL", "@anonixx")
    real = httpx.AsyncClient

    def use(answer):
        calls = []

        async def handle(request):
            if request.method == "GET":
                return httpx.Response(200, content=b"file")
            calls.append((request.url.path.rsplit("/", 1)[1], (await request.aread())))
            return answer(request)

        monkeypatch.setattr(tg_module.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handle), **kw))
        return calls
    return use


def _post(urls, kind="video"):
    return asyncio.run(TelegramPublisher().post(urls, kind, "hello", LINK))


def test_telegram_sends_the_video_and_returns_its_link(telegram):
    message = {"message_id": 7, "chat": {"username": "anonixx"}}
    calls = telegram(lambda r: httpx.Response(200, json={"ok": True, "result": message}))
    assert _post(["https://m/a.mp4"])["url"] == "https://t.me/anonixx/7"
    assert calls[0][0] == "sendVideo" and LINK.encode() in calls[0][1]


def test_telegram_sends_photos_as_one_album(telegram):
    calls = telegram(lambda r: httpx.Response(200, json={"ok": True, "result": [{"message_id": 9, "chat": {}}]}))
    assert _post(["https://m/a.jpg", "https://m/b.jpg"], "photo")["post_id"] == "9"
    assert [c[0] for c in calls] == ["sendMediaGroup"]


def test_telegram_refusal_is_a_plain_failure_without_the_token(telegram):
    telegram(lambda r: httpx.Response(403, json={"ok": False, "description": "bot is not a member"}))
    with pytest.raises(RuntimeError, match="not a member") as error:
        _post(["https://m/a.mp4"])
    assert "secret" not in str(error.value)


def test_lost_reply_is_never_sent_again(telegram):
    def lost(request):
        raise httpx.ReadTimeout("slow")
    calls = telegram(lost)
    with pytest.raises(PublishUnconfirmed):
        _post(["https://m/a.mp4"])
    assert len(calls) == 1
