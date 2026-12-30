"""Guests in a browser get every drop. Google, server renders and the app get safe ones. No network, no database."""

import asyncio

import pytest

from app.api.v1 import public
from app.utils.content_mode import GUEST_FILTER, SAFE_FILTER

CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"
GOOGLE = "Mozilla/5.0 AppleWebKit/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/131.0"


@pytest.fixture
def asked(monkeypatch):
    """What the feed asked the database for."""
    got = {}

    async def none(*_, **__):
        return None

    async def empty(*_, **__):
        return {}

    async def page(db, query, *_):
        got["stream"] = query
        return [], None, False

    async def extras(db, **kw):
        got.update(kw)

    async def formatted(*_):
        return []

    monkeypatch.setattr(public.scheduled_publisher, "nudge", lambda db: None)
    monkeypatch.setattr(public.taste, "load", empty)
    monkeypatch.setattr(public.taste, "seed_drop", none)
    monkeypatch.setattr(public.ranker, "day_context", none)
    monkeypatch.setattr(public, "_fetch_for_you", page)
    monkeypatch.setattr(public, "first_page_extras", extras)
    monkeypatch.setattr(public, "batch_format_drops", formatted)
    public._newcomer_cache.clear()
    yield got
    public._newcomer_cache.clear()


def load(mode, agent):
    asyncio.run(public.public_feed(cursor=None, limit=10, like=None, x_country=None, x_device_id=None, x_tz=None,
                                   x_content_mode=mode, user_agent=agent, db=None))


def test_a_guest_in_a_browser_gets_everything_but_unchecked_media(asked):
    load("full", CHROME)
    assert "sensitivity" not in asked["pool_query"]
    assert asked["pool_query"]["media_review"] == GUEST_FILTER["media_review"]
    assert asked["pool_query"]["moderation_status"] == "visible"


@pytest.mark.parametrize("mode, agent", [("full", GOOGLE), ("full", None), (None, CHROME), ("safe", CHROME), (None, "node")])
def test_everyone_else_gets_safe_drops(asked, mode, agent):
    load(mode, agent)
    assert asked["pool_query"]["sensitivity"] == SAFE_FILTER["sensitivity"]
    assert asked["stream"]["$and"][0]["sensitivity"] == SAFE_FILTER["sensitivity"]


def test_a_new_guest_still_opens_on_a_safe_drop(asked):
    load("full", CHROME)
    assert asked["opener_query"]["sensitivity"] == SAFE_FILTER["sensitivity"]


def test_google_never_gets_a_guests_cached_page(asked):
    load("full", CHROME)
    asked.clear()
    load("full", GOOGLE)
    assert asked["pool_query"]["sensitivity"] == SAFE_FILTER["sensitivity"]
