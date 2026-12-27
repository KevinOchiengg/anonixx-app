"""Sharing drops on other apps: titles and screens fit, the right drops are blocked, and Telegram posts once
and only by hand. Nothing here touches the network."""

import asyncio

import httpx
import pytest


from app.api.v1 import publisher as api
from app.config import settings
from app.services import social_file
from app.services import telegram_publisher as tg_module
from app.services.social_post import PublishUnconfirmed
from app.services.telegram_publisher import CAPTION_LIMIT, TelegramPublisher, build_text
from tests.test_social_publishing import OK, FakePage, _tick, setup  # noqa: F401

LINK = "https://anonixx.com/s/ab2c"


# ── Words on the video ───────────────────────────────────────────
@pytest.mark.parametrize("look", ["clean", "home"])
@pytest.mark.parametrize("text", ["One line", "Head\nbody", "long words " * 60, "x" * 400, "🛏️", None])
def test_title_stays_inside_the_frame(look, text):
    spec = social_file.LAYOUT[look]
    rows = social_file._title(text, look)
    assert all(font.getlength(words) <= spec["width"] + 40 for words, font, _ in rows)
    assert sum(r[2] for r in rows) <= 480


@pytest.mark.parametrize("look", ["clean", "home"])
def test_long_confession_is_split_into_screens_that_fit(look):
    text = "\n".join(f"{n} is a line somebody wrote late at night and never sent." for n in range(80))
    pages = social_file._pages(text, look)
    top, bottom = social_file.LAYOUT[look]["text"]
    assert len(pages) == social_file.MAX_PAGES
    assert all(sum(r[2] for r in page) <= bottom - top - 110 for page in pages)
    assert [r[0] for r in pages[-1] if r[0]][-1].endswith("…")


def test_nothing_is_lost_between_screens():
    words = " ".join(f"word{n}" for n in range(150))
    pages = social_file._pages(words, "clean")
    assert len(pages) > 1
    assert " ".join(r[0] for page in pages for r in page if r[0]) == words


def test_edited_drop_gets_new_files():
    drop = {"_id": 1, "confession": "before"}
    drop["social_files"] = {"clean": {"sig": social_file._signature(drop), "urls": ["a"]}}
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
        assert look == "home"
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
