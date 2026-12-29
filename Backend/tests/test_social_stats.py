"""Our posts: what we read from Meta, when we read it, and the fair 7-day comparison. Meta and the database are faked."""

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from bson import ObjectId

from app.config import settings
from app.services import social_stats
from app.services.social_stats import LINKS_OUT_AT, STATS, collect, report
from tests.test_social_publishing import Collection as Plain
from tests.test_social_publishing import _get, _matches

DAY = timedelta(days=1)
NOW = LINKS_OUT_AT + 10 * DAY


class Collection(Plain):
    async def update_one(self, query, update, upsert=False):
        if upsert and not any(_matches(d, query) for d in self.docs):
            self.docs.append(dict(query))
        return await super().update_one(query, update)

    async def distinct(self, key, query):
        return list({_get(d, key) for d in self.docs if _matches(d, query)})


class Db(dict):
    def __missing__(self, name):
        self[name] = Collection()
        return self[name]


@pytest.fixture
def meta(monkeypatch):
    """Answers for Meta by path; every request is noted in `asked`."""
    class Meta:
        answers, asked = {}, []

    async def get(self, url, params=None, **_):
        path = url.split("/v27.0/")[1]
        Meta.asked.append((path, params))
        answer = Meta.answers.get(path, {"data": []})
        if isinstance(answer, Exception):
            raise answer
        return httpx.Response(200, json=answer)

    async def ready():
        return None

    Meta.answers, Meta.asked = {}, []
    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    monkeypatch.setattr(social_stats.meta_token, "prepare", ready)
    monkeypatch.setattr(social_stats, "_now", lambda: NOW)
    monkeypatch.setattr(settings, "FACEBOOK_PAGE_ACCESS_TOKEN", "key")
    monkeypatch.setattr(settings, "FACEBOOK_PAGE_ID", "1")
    monkeypatch.setattr(settings, "INSTAGRAM_ACCOUNT_ID", "2")
    return Meta


def insights(**numbers):
    return {"data": [{"name": k, "values": [{"value": v}]} for k, v in numbers.items()]}


def entry(at, **platforms):
    return {"_id": ObjectId(), "processed_at": at, "drop_id": str(ObjectId()), "confession": "Words",
            "platforms": {p: {"status": "posted", **r} for p, r in platforms.items()}}


def only(db):
    [stat] = db[STATS].docs
    return stat


def test_reads_a_facebook_video(meta):
    db, e = Db(), entry(NOW - DAY, facebook={"post_id": "55", "url": "https://www.facebook.com/1/videos/55"})
    db["publisher_queue"].docs.append(e)
    meta.answers["55/video_insights"] = insights(
        fb_reels_total_plays=40, blue_reels_play_count=30, post_video_avg_time_watched=8200,
        post_video_likes_by_reaction_type={"REACTION_LIKE": 2, "REACTION_LOVE": 1},
    )
    assert asyncio.run(collect(db)) == 1
    stat = only(db)
    assert (stat["views"], stat["watch_ms"], stat["likes"]) == (40, 8200, 3)
    assert "week" not in stat


def test_reads_a_facebook_photo_by_its_page_post(meta):
    db = Db()
    db["publisher_queue"].docs.append(entry(NOW - DAY, facebook={"post_id": "77", "url": "https://www.facebook.com/1_88"}))
    meta.answers["1_88/insights"] = insights(post_media_view=12)
    meta.answers["1_88"] = {"id": "1_88", "reactions": {"data": [], "summary": {"total_count": 4}}}
    asyncio.run(collect(db))
    assert (only(db)["views"], only(db)["likes"]) == (12, 4)


@pytest.mark.parametrize("url, watch", [("https://www.instagram.com/reel/a/", True), ("https://www.instagram.com/p/a/", False)])
def test_asks_instagram_for_watch_time_on_reels_only(meta, url, watch):
    db = Db()
    db["publisher_queue"].docs.append(entry(NOW - DAY, instagram={"post_id": "9", "url": url}))
    meta.answers["9/insights"] = insights(views=20, likes=0)
    asyncio.run(collect(db))
    assert ("ig_reels_avg_watch_time" in meta.asked[0][1]["metric"]) is watch
    assert (only(db)["views"], only(db)["likes"]) == (20, 0)


def test_no_numbers_yet_is_not_zero(meta):
    db = Db()
    db["publisher_queue"].docs.append(entry(NOW - DAY, instagram={"post_id": "9", "url": None}))
    asyncio.run(collect(db))
    assert "views" not in only(db)


def test_the_7_day_total_is_kept_once(meta):
    db = Db()
    db["publisher_queue"].docs.append(entry(NOW - 7 * DAY, instagram={"post_id": "9", "url": None}))
    meta.answers["9/insights"] = insights(views=100)
    asyncio.run(collect(db))
    assert only(db)["week"] == {"views": 100}
    only(db)["read_at"] = NOW - 9 * DAY
    meta.answers["9/insights"] = insights(views=150)
    asyncio.run(collect(db))
    assert (only(db)["views"], only(db)["week"]) == (150, {"views": 100})


def test_a_post_first_read_too_late_has_no_7_day_total(meta):
    db = Db()
    db["publisher_queue"].docs.append(entry(NOW - 9 * DAY, instagram={"post_id": "9", "url": None}))
    meta.answers["9/insights"] = insights(views=100)
    asyncio.run(collect(db))
    assert only(db)["views"] == 100 and "week" not in only(db)


@pytest.mark.parametrize("age, read, due", [
    (timedelta(days=2), timedelta(hours=11), False),
    (timedelta(days=2), timedelta(hours=12), True),
    (timedelta(days=20), timedelta(days=2), False),
    (timedelta(days=20), timedelta(days=3), True),
    (timedelta(days=7, minutes=5), timedelta(minutes=15), True),    # just turned 7 days old
    (timedelta(days=7, hours=2), timedelta(minutes=15), False),     # tried a moment ago without luck
    (timedelta(days=7, hours=2), timedelta(hours=1), True),
])
def test_when_a_post_is_read_again(age, read, due):
    assert social_stats._is_due(NOW - age, {"read_at": NOW - read}, NOW) is due


def test_a_removed_post_keeps_its_last_numbers_and_the_rest_are_read(meta):
    db = Db()
    gone, fine = (entry(NOW - DAY, instagram={"post_id": i, "url": None}) for i in ("9", "10"))
    db["publisher_queue"].docs += [gone, fine]
    db[STATS].docs.append({"_id": f"{gone['_id']}:instagram", "views": 7, "read_at": NOW - DAY, "posted_at": NOW - DAY})
    meta.answers["9/insights"] = {"error": {"code": 100, "message": "does not exist"}}
    meta.answers["10/insights"] = insights(views=3)
    assert asyncio.run(collect(db)) == 1
    rows = {s["_id"]: s for s in db[STATS].docs}
    assert rows[f"{gone['_id']}:instagram"]["views"] == 7 and rows[f"{gone['_id']}:instagram"]["error"] == "does not exist"
    assert rows[f"{fine['_id']}:instagram"]["views"] == 3


@pytest.mark.parametrize("answer", [{"error": {"code": 190, "message": "Key ended"}}, httpx.ConnectTimeout("slow")])
def test_stops_asking_and_says_so_when_meta_refuses_us(meta, answer):
    db = Db()
    db["publisher_queue"].docs += [entry(NOW - DAY, instagram={"post_id": "9", "url": None}) for _ in range(3)]
    meta.answers["9/insights"] = answer
    asyncio.run(collect(db))
    assert len(meta.asked) == 1 and not db[STATS].docs
    assert asyncio.run(report(db, NOW - 7 * DAY))["problem"]


def test_report_counts_visits_and_compares_first_7_days(meta):
    db = Db()
    old = entry(LINKS_OUT_AT - DAY, facebook={"post_id": "1", "url": None}, instagram={"post_id": "2", "url": None})
    new = entry(LINKS_OUT_AT + DAY, facebook={"post_id": "3", "url": None})
    young = entry(NOW - DAY, facebook={"post_id": "4", "url": None})
    db["publisher_queue"].docs += [old, new, young]

    def stat(e, platform, views, week):
        db[STATS].docs.append({"_id": f"{e['_id']}:{platform}", "entry_id": e["_id"], "platform": platform,
                               "posted_at": e["processed_at"], "views": views, "watch_ms": 1000 * week, "week": {"views": week}})
    stat(old, "facebook", 30, 10)
    stat(old, "instagram", 50, 20)
    stat(new, "facebook", 20, 20)
    db["social_links"].docs += [{"_id": c, "entry_id": e["_id"], "platform": "facebook"} for c, e in (("aaaa", old), ("bbbb", new))]

    def visit(sid, code, at, source="facebook", medium="post"):
        db["site_events"].docs.append({"type": "view", "sid": sid, "created_at": at,
                                       "utm": {"source": source, "medium": medium, "campaign": code}})
    visit("s1", "aaaa", old["processed_at"] + DAY)
    visit("s1", "aaaa", old["processed_at"] + DAY)          # the same visit twice
    visit("s2", "aaaa", old["processed_at"] + 8 * DAY)      # after the first 7 days
    visit("s3", "bbbb", new["processed_at"] + DAY)
    visit("s4", "bio", NOW - DAY, "instagram", "bio")

    out = asyncio.run(report(db, NOW - 30 * DAY))
    assert out["totals"] == {"posts": 4, "counted": 3, "views": 100, "watched": 17.0, "visits": 4, "bio_visits": 1}
    assert [r["visits"] for r in out["posts"]] == [None, 1, 2, None]
    assert out["comparison"]["link"] == {"posts": 2, "views": 15.0, "visits": 1.0}
    assert out["comparison"]["no_link"] == {"posts": 1, "views": 20.0, "visits": 1.0}
    assert (out["comparison"]["waiting"], out["comparison"]["next_at"]) == (1, young["processed_at"] + 7 * DAY)
