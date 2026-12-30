"""The blur tick on an official post veils the drop and never touches its 18+ label. No network, no database."""

import asyncio

import pytest

from app.api.v1 import admin

DROP_ID = "6" * 24


class Drops:
    def __init__(self, drop):
        self.drop, self.saved = drop, {}

    async def find_one(self, *_):
        return self.drop

    async def update_one(self, _, change):
        self.saved = change["$set"]


def edit(monkeypatch, drop, **fields):
    async def none(*_, **__):
        return None

    monkeypatch.setattr(admin, "audit", none)
    drops = Drops({"is_admin_drop": True, "media_url": "x", "media_type": "video", **drop})
    out = asyncio.run(admin.edit_admin_drop(
        DROP_ID, admin.AdminEditDropRequest(confession="hello", **fields), admin_id="1", db={"drops": drops}))
    return drops.saved, out


@pytest.mark.parametrize("tick", [True, False])
def test_the_tick_sets_only_the_veil(monkeypatch, tick):
    saved, out = edit(monkeypatch, {}, mature=tick)
    assert saved["sensitive"] is tick and out["mature"] is tick
    assert "sensitivity" not in saved and "blur" not in saved


def test_a_text_edit_leaves_the_veil_alone(monkeypatch):
    saved, _ = edit(monkeypatch, {})
    assert "sensitive" not in saved


def test_hookups_are_never_veiled(monkeypatch):
    saved, out = edit(monkeypatch, {"kind": "hookup"}, mature=True)
    assert saved["sensitive"] is False and out["mature"] is False
