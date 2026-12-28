"""Social publishing: no double posts, stuck posts recover, only failed platforms are retried.
Meta and the database are faked; nothing here touches the network."""

import asyncio
import copy
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from bson import ObjectId

from app.config import settings
from app.services import facebook_publisher as fb_module
from app.services import meta_token
from app.services import instagram_publisher as ig_module
from app.services.caption_engine import build_caption
from app.services.social_links import drop_link
from app.services.social_post import PublishUnconfirmed
from app.tasks import publisher_worker as worker_module
from app.tasks.publisher_worker import MAX_RETRIES, STUCK_AFTER, PublisherWorker

NOW = datetime.now(timezone.utc)
META_TIME = "%Y-%m-%dT%H:%M:%S+0000"


# ── A small in-memory stand-in for Motor ─────────────────────────

def _get(doc, path):
    for key in path.split("."):
        doc = doc.get(key) if isinstance(doc, dict) else None
    return doc


def _matches(doc, query):
    for key, want in query.items():
        if key == "$or":
            if not any(_matches(doc, q) for q in want):
                return False
            continue
        have = _get(doc, key)
        if not (isinstance(want, dict) and any(k.startswith("$") for k in want)):
            if have != want:
                return False
            continue
        for op, value in want.items():
            ok = {
                "$in": lambda: have in value,
                "$lt": lambda: have is not None and have < value,
                "$lte": lambda: have is not None and have <= value,
                "$gte": lambda: have is not None and have >= value,
                "$exists": lambda: (have is not None) == value,
            }[op]()
            if not ok:
                return False
    return True


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction=1):
        self.docs.sort(key=lambda d: d[key], reverse=direction < 0)
        return self

    def limit(self, n):
        self.docs = self.docs[:n]
        return self

    async def to_list(self, length=None):
        return copy.deepcopy(self.docs[:length])


class Result:
    def __init__(self, n):
        self.matched_count = self.modified_count = n


class Collection:
    def __init__(self, docs=()):
        self.docs = list(docs)

    def find(self, query, *_):
        return Cursor([d for d in self.docs if _matches(d, query)])

    async def find_one(self, query, *_, **__):
        return next((copy.deepcopy(d) for d in self.docs if _matches(d, query)), None)

    async def insert_one(self, doc):
        self.docs.append(doc)

    async def update_one(self, query, update):
        for doc in self.docs:
            if _matches(doc, query):
                for path in update.get("$unset", {}):
                    *parents, last = path.split(".")
                    (_get(doc, ".".join(parents)) if parents else doc).pop(last, None)
                for path, value in update.get("$set", {}).items():
                    *parents, last = path.split(".")
                    target = doc
                    for key in parents:
                        target = target.setdefault(key, {})
                    target[last] = copy.deepcopy(value)
                return Result(1)
        return Result(0)

    async def update_many(self, query, update):
        return Result(0)

    async def find_one_and_update(self, query, update, **_):
        doc = next((d for d in self.docs if _matches(d, query)), None)
        if doc:
            await self.update_one({"_id": doc["_id"]}, update)
        return copy.deepcopy(doc)


class FakePage:
    """A connected platform that answers with the given outcomes, in order."""

    def __init__(self, *outcomes):
        self.outcomes, self.calls = list(outcomes), 0
        self.comments, self.commenting, self.accepts = [], False, True

    def is_configured(self):
        return True

    async def _post(self, on_send=None, **_):
        self.calls += 1
        await on_send()
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        return {"post_id": "1", "thread_id": "page_1", "url": "https://example.com/1"}

    async def can_comment(self):
        return self.commenting

    async def comment(self, thread_id, text):
        self.comments.append((thread_id, text))
        return self.accepts

    post_text = post_image = post_video = _post


OK = "ok"


@pytest.fixture
def setup(monkeypatch):
    def build(entry=None, **pages):
        drop_id = ObjectId()
        doc = {
            "_id": ObjectId(), "drop_id": str(drop_id), "media_type": "text", "confession": "hello",
            "teaser_image_url": "https://example.com/card.jpg", "submitted_at": NOW, "status": "queued",
            "retry_count": 0, **(entry or {}),
        }
        db = {
            "publisher_queue": Collection([doc]),
            "drops": Collection([{"_id": drop_id, "kind": "confession", "confession": "hello"}]),
            "social_links": Collection(),
        }

        async def get_db():
            return db

        monkeypatch.setattr(worker_module, "get_database", get_db)
        monkeypatch.setattr(worker_module, "PUBLISHERS", pages)
        for name, page in pages.items():
            monkeypatch.setattr(worker_module, f"{name}_publisher", page)
        return PublisherWorker(), db, doc
    return build


async def _tick(worker):
    await worker.process_batch(force=True)
    await asyncio.gather(*worker._jobs)


def _make_due(doc):
    doc["next_retry_at"] = NOW - timedelta(seconds=1)


# ── The worker ───────────────────────────────────────────────────

def test_only_the_failed_platform_is_retried(setup):
    facebook, instagram = FakePage(OK), FakePage(RuntimeError("busy"), OK)
    worker, _, doc = setup(facebook=facebook, instagram=instagram)

    asyncio.run(_tick(worker))
    assert doc["status"] == "partial" and doc["next_retry_at"]
    _make_due(doc)
    asyncio.run(_tick(worker))

    assert doc["status"] == "posted"
    assert (facebook.calls, instagram.calls) == (1, 2)


def test_retries_stop_at_the_limit(setup):
    facebook, instagram = FakePage(OK), FakePage(*[RuntimeError("busy")] * MAX_RETRIES)
    worker, _, doc = setup(facebook=facebook, instagram=instagram)
    for _ in range(MAX_RETRIES + 2):
        asyncio.run(_tick(worker))
        if doc["next_retry_at"]:
            _make_due(doc)
    assert doc["status"] == "partial" and doc["next_retry_at"] is None
    assert (facebook.calls, instagram.calls) == (1, MAX_RETRIES)


def test_unconfirmed_post_is_never_sent_again(setup):
    facebook = FakePage(PublishUnconfirmed())
    worker, _, doc = setup(facebook=facebook)
    asyncio.run(_tick(worker))
    asyncio.run(_tick(worker))
    assert doc["status"] == "unconfirmed" and doc["next_retry_at"] is None
    assert facebook.calls == 1


def test_manual_post_is_not_retried(setup):
    facebook = FakePage(RuntimeError("no"))
    worker, _, doc = setup({"manual": True, "only": ["facebook"]}, facebook=facebook)
    asyncio.run(_tick(worker))
    asyncio.run(_tick(worker))
    assert doc["status"] == "failed_permanent" and facebook.calls == 1


def test_two_workers_post_once(setup):
    facebook = FakePage(OK)
    worker, _, doc = setup(facebook=facebook)

    async def both():
        entry = copy.deepcopy(doc)
        await asyncio.gather(worker._process_entry(entry), PublisherWorker()._process_entry(copy.deepcopy(entry)))

    asyncio.run(both())
    assert facebook.calls == 1 and doc["status"] == "posted"


def _stuck(**extra):
    return {"status": "processing", "processing_started_at": NOW - STUCK_AFTER - timedelta(minutes=1), "claim": ObjectId(), **extra}


def test_stuck_post_is_retried_where_nothing_was_sent(setup):
    facebook, instagram = FakePage(OK), FakePage(OK)
    worker, _, doc = setup(_stuck(platforms={"facebook": {"status": "posted"}}), facebook=facebook, instagram=instagram)
    asyncio.run(_tick(worker))
    assert doc["status"] == "partial" and doc["next_retry_at"]
    _make_due(doc)
    asyncio.run(_tick(worker))
    assert doc["status"] == "posted"
    assert (facebook.calls, instagram.calls) == (0, 1)


@pytest.mark.parametrize("extra", [
    {"platforms": {"facebook": {"status": "sending"}}},   # stopped during the send
    {"claim": None},                                       # stuck since before claims existed
])
def test_stuck_post_that_may_be_live_waits_for_a_person(setup, extra):
    facebook = FakePage(OK)
    worker, _, doc = setup(_stuck(**extra), facebook=facebook)
    asyncio.run(_tick(worker))
    asyncio.run(_tick(worker))
    assert doc["status"] == "unconfirmed" and facebook.calls == 0


def test_post_still_in_progress_is_left_alone(setup):
    worker, _, doc = setup(_stuck(processing_started_at=NOW), facebook=FakePage())
    asyncio.run(_tick(worker))
    assert doc["status"] == "processing"


def test_old_partial_posts_are_not_picked_up(setup):
    facebook = FakePage(OK)
    worker, _, doc = setup({"status": "partial", "platforms": {"facebook": {"status": "failed"}}}, facebook=facebook)
    asyncio.run(_tick(worker))
    assert facebook.calls == 0


def test_worker_that_lost_its_claim_does_not_post(setup):
    sent = []

    class TakenOver(FakePage):
        async def post_image(self, on_send=None, **_):
            doc["claim"] = ObjectId()
            await on_send()
            sent.append(1)

    worker, _, doc = setup(facebook=TakenOver())
    asyncio.run(_tick(worker))
    assert not sent and doc["status"] == "processing"


# ── Tracked links ────────────────────────────────────────────────

def test_facebook_retry_keeps_the_same_short_link(setup):
    facebook = FakePage(RuntimeError("busy"), OK)
    facebook.commenting = True
    worker, db, doc = setup(facebook=facebook)
    asyncio.run(_tick(worker))
    _make_due(doc)
    asyncio.run(_tick(worker))
    links = db["social_links"].docs
    assert len(links) == 1 and links[0]["drop_id"] == doc["drop_id"]
    assert facebook.comments == [("page_1", f"https://anonixx.com/s/{links[0]['_id']}")]


def test_without_the_permission_the_post_goes_out_without_a_link(setup):
    facebook = FakePage(OK)
    worker, db, doc = setup(facebook=facebook)
    asyncio.run(_tick(worker))
    assert doc["status"] == "posted" and not facebook.comments and not db["social_links"].docs
    assert "link_to_add" not in doc["platforms"]["facebook"]


@pytest.mark.parametrize("accepts", [True, False])
def test_the_link_goes_in_the_first_comment(setup, accepts):
    facebook = FakePage(OK)
    facebook.commenting, facebook.accepts = True, accepts
    worker, db, doc = setup(facebook=facebook)
    asyncio.run(_tick(worker))
    link = f"anonixx.com/s/{db['social_links'].docs[0]['_id']}"
    assert facebook.comments == [("page_1", f"https://{link}")]
    assert doc["status"] == "posted" and facebook.calls == 1   # a lost comment never posts the drop again
    assert doc["platforms"]["facebook"].get("link_to_add") == (None if accepts else link)


def test_no_comment_on_a_post_that_failed(setup):
    facebook = FakePage(RuntimeError("busy"))
    facebook.commenting = True
    worker, _, _ = setup(facebook=facebook)
    asyncio.run(_tick(worker))
    assert facebook.comments == []


@pytest.mark.parametrize("platform", ["tiktok", "facebook", "instagram", "x"])
def test_captions_are_only_the_drops_words(platform):
    assert build_caption(" hello ", platform) == "hello" and build_caption("", platform) == ""


def test_a_long_caption_is_cut_to_fit_x():
    assert build_caption("a" * 280, "x") == "a" * 280
    assert build_caption("a" * 281, "x") == "a" * 279 + "…"


def test_x_link_opens_the_drop_and_names_x():
    assert drop_link("abc", "x") == "https://anonixx.com/drop/abc?utm_source=x&utm_medium=post&utm_campaign=abc"


# ── The Meta clients, when the reply is lost ─────────────────────

@pytest.fixture
def meta(monkeypatch):
    monkeypatch.setattr(settings, "FACEBOOK_PAGE_ID", "page")
    monkeypatch.setattr(settings, "FACEBOOK_PAGE_ACCESS_TOKEN", "token")
    monkeypatch.setattr(settings, "INSTAGRAM_ACCOUNT_ID", "ig")
    monkeypatch.setattr(meta_token, "_page_keys", {"token": "token"})   # already the Page's own key
    monkeypatch.setattr(fb_module, "CHECK_DELAYS", (0,))
    monkeypatch.setattr(ig_module, "CHECK_DELAYS", (0,))
    real = httpx.AsyncClient

    def use(handler):
        monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return use


@pytest.mark.parametrize("lost", ["timeout", "server_error"])
def test_facebook_finds_the_post_after_a_lost_reply(meta, lost):
    posts = []

    def handler(request):
        if request.method == "POST":
            posts.append(request)
            if lost == "timeout":
                raise httpx.ReadTimeout("slow")
            return httpx.Response(500, json={"error": {"code": 2}})
        made = datetime.now(timezone.utc).strftime(META_TIME)
        return httpx.Response(200, json={"data": [
            {"id": "page_9", "message": "hello", "created_time": made, "permalink_url": "https://www.facebook.com/9"},
        ]})

    meta(handler)
    result = asyncio.run(fb_module.facebook_publisher.post_image("https://example.com/a.jpg", "hello"))
    assert result == {"post_id": "page_9", "thread_id": "page_9", "url": "https://www.facebook.com/9", "status": "posted"}
    assert len(posts) == 1


def test_facebook_ignores_an_older_post_with_the_same_caption(meta):
    old = (NOW - timedelta(days=1)).strftime(META_TIME)

    def handler(request):
        if request.method == "POST":
            raise httpx.ReadTimeout("slow")
        return httpx.Response(200, json={"data": [{"id": "1", "message": "hello", "created_time": old}]})

    meta(handler)
    with pytest.raises(PublishUnconfirmed):
        asyncio.run(fb_module.facebook_publisher.post_text("hello"))


def test_connection_that_never_opened_is_a_plain_failure(meta):
    def handler(request):
        raise httpx.ConnectError("down")

    meta(handler)
    with pytest.raises(httpx.ConnectError):
        asyncio.run(fb_module.facebook_publisher.post_text("hello"))


def test_rejected_post_is_a_plain_failure(meta):
    meta(lambda request: httpx.Response(400, json={"error": {"code": 100, "message": "bad"}}))
    with pytest.raises(RuntimeError):
        asyncio.run(fb_module.facebook_publisher.post_text("hello"))


@pytest.mark.parametrize("status,live", [("PUBLISHED", True), ("FINISHED", False)])
def test_instagram_checks_the_container_after_a_lost_reply(meta, status, live):
    publishes = []

    def handler(request):
        path = request.url.path
        if path.endswith("/media_publish"):
            publishes.append(request)
            raise httpx.ReadTimeout("slow")
        if request.method == "POST":
            return httpx.Response(200, json={"id": "container"})
        if path.endswith("/container"):
            return httpx.Response(200, json={"status_code": status})
        made = datetime.now(timezone.utc).strftime(META_TIME)
        return httpx.Response(200, json={"data": [{"id": "7", "permalink": "https://instagram.com/p/7", "timestamp": made}]})

    meta(handler)
    post = ig_module.instagram_publisher.post_image("https://example.com/a.jpg", "hello")
    if live:
        assert asyncio.run(post)["url"] == "https://instagram.com/p/7"
    else:
        with pytest.raises(PublishUnconfirmed):
            asyncio.run(post)
    assert len(publishes) == 1


# ── The link comment ─────────────────────────────────────────────

@pytest.mark.parametrize("answers,sent,ok", [([200], 1, True), ([400, 200], 2, True), ([400] * 3, 3, False), ([500], 1, False), (["lost"], 1, False)])
def test_a_comment_is_retried_only_when_refused(meta, monkeypatch, answers, sent, ok):
    monkeypatch.setattr(fb_module, "COMMENT_DELAYS", (0, 0, 0))
    asked, left = [], list(answers)

    def handler(request):
        asked.append(request.url.path)
        answer = left.pop(0)
        if answer == "lost":
            raise httpx.ReadTimeout("slow")
        return httpx.Response(answer, json={"id": "c"})

    meta(handler)
    assert asyncio.run(fb_module.facebook_publisher.comment("page_1", "https://anonixx.com/s/7kq2")) is ok
    assert len(asked) == sent and asked[0].endswith("/page_1/comments")


@pytest.mark.parametrize("answer,can", [
    ({"data": [{"permission": "pages_manage_engagement", "status": "granted"}]}, True),
    ({"data": [{"permission": "pages_manage_engagement", "status": "declined"}]}, False),
    ({"data": [{"permission": "pages_manage_posts", "status": "granted"}]}, False),
    ({"error": {"code": 190}}, False),
])
def test_comments_only_when_the_key_allows_it(meta, monkeypatch, answer, can):
    monkeypatch.setattr(meta_token, "_can_comment", {})
    meta(lambda request: httpx.Response(200, json=answer))
    assert asyncio.run(fb_module.facebook_publisher.can_comment()) is can


# ── The system user's key ────────────────────────────────────────

def test_the_system_users_key_is_swapped_for_the_pages_once(meta, monkeypatch):
    monkeypatch.setattr(meta_token, "_page_keys", {})
    asked, used = [], []

    def handler(request):
        key = request.url.params["access_token"]
        if request.method == "GET" and request.url.path.endswith("/page"):
            asked.append(key)
            return httpx.Response(200, json={"access_token": "page-key", "id": "page"})
        used.append(key)
        return httpx.Response(200, json={"id": "1"})

    meta(handler)
    for _ in range(2):
        asyncio.run(fb_module.facebook_publisher.post_text("hello"))
    asyncio.run(ig_module.instagram_publisher.post_image("https://example.com/a.jpg", "hello"))
    assert asked == ["token"] and set(used) == {"page-key"}


def test_a_refused_key_posts_nothing_and_never_shows_the_key(meta, monkeypatch):
    monkeypatch.setattr(meta_token, "_page_keys", {})
    sent = []

    def handler(request):
        sent.append(request.method)
        return httpx.Response(400, json={"error": {"code": 190, "message": "session invalid"}})

    meta(handler)
    with pytest.raises(RuntimeError, match="190") as error:
        asyncio.run(fb_module.facebook_publisher.post_text("hello"))
    assert sent == ["GET"] and "token" not in str(error.value)
