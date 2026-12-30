"""Knocking on someone who has no drop: who can be knocked on, and where the coins go. In-memory database."""

import asyncio
from datetime import timedelta

import pytest
from bson import ObjectId
from fastapi import HTTPException
from mongomock_motor import AsyncMongoMockClient
from pymongo.errors import DuplicateKeyError

from app.api.v1 import chat_profile, drops, unlock_requests as knocks

ME, THEM = str(ObjectId()), str(ObjectId())
COST = drops.COINS_UNLOCK_COST


@pytest.fixture
def db(monkeypatch):
    async def quiet(*_, **__):
        return None

    async def debit(db, user_id, amount, reason, description, meta=None):
        done = await db["users"].update_one(
            {"_id": ObjectId(user_id), "coin_balance": {"$gte": amount}}, {"$inc": {"coin_balance": -amount}})
        if not done.modified_count:
            raise ValueError("Insufficient coins")

    for name in ("send_push_notification", "emit_unlock_request_received", "emit_unlock_request_accepted",
                 "emit_unlock_request_declined", "emit_unlock_request_cancelled"):
        monkeypatch.setattr(knocks, name, quiet)
    monkeypatch.setattr(knocks.activity, "record", quiet)
    monkeypatch.setattr(drops, "send_push_notification", quiet)
    monkeypatch.setattr(knocks, "debit_coins", debit)   # the real one needs an update the mock can't run
    return AsyncMongoMockClient(tz_aware=True)["test"]


def run(db, steps, me=None, them=None):
    async def go():
        await db["users"].insert_many([
            {"_id": ObjectId(ME), "anonymous_name": "Me", "age_verified": True, "coin_balance": 10, **(me or {})},
            {"_id": ObjectId(THEM), "anonymous_name": "Davvy", "age_verified": True, "coin_balance": 0, **(them or {})},
        ])
        return await steps()
    return asyncio.run(go())


def knock(db, sender=ME, target=THEM):
    body = knocks.CreateUnlockRequestBody(target_type="user", target_id=target)
    return knocks.create_unlock_request(body, current_user_id=sender, db=db)


async def coins(db, user=ME):
    return (await db["users"].find_one({"_id": ObjectId(user)}))["coin_balance"]


def test_no_drop_offers_the_person(db):
    async def steps():
        t = await chat_profile.get_knock_target(THEM, current_user_id=ME, db=db)
        assert t["post"] is None and t["person"] is True
        room = await chat_profile.get_room_preview(THEM, None, current_user_id=ME, db=db)
        assert room["person"] is True and room["my_request"] is None
        await knock(db)
        room = await chat_profile.get_room_preview(THEM, None, current_user_id=ME, db=db)
        assert room["my_request"]["status"] == "pending"
    run(db, steps)


def test_a_drop_still_comes_first(db):
    async def steps():
        await db["drops"].insert_one({"sender_id": THEM, "is_active": True, "kind": "confession", "confession": "hi"})
        t = await chat_profile.get_knock_target(THEM, current_user_id=ME, db=db)
        assert t["post"]["kind"] == "confession" and t["person"] is False
    run(db, steps)


def test_accept_keeps_the_fee_once_and_opens_the_chat(db):
    async def steps():
        r = await knock(db)
        assert r["status"] == "pending" and await coins(db) == 10 - COST
        again = await knock(db)
        assert again["already"] and await coins(db) == 10 - COST
        done = await knocks.accept_unlock_request(r["request_id"], current_user_id=THEM, db=db)
        assert await coins(db) == 10 - COST and await coins(db, THEM) == 0
        chat = await db["drop_connections"].find_one({"_id": ObjectId(done["connection_id"])})
        assert (chat["sender_id"], chat["unlocker_id"], chat["sender_anonymous_name"]) == (THEM, ME, "Davvy")
        assert (await knock(db))["connection_id"] == done["connection_id"] and await coins(db) == 10 - COST
    run(db, steps)


@pytest.mark.parametrize("how", ["decline", "cancel", "no answer", "never wrote"])
def test_the_coins_come_back(db, how):
    async def steps():
        rid = (await knock(db))["request_id"]
        past = knocks.now_utc() - timedelta(minutes=1)
        row = {"_id": ObjectId(rid)}
        if how == "decline":
            await knocks.decline_unlock_request(rid, current_user_id=THEM, db=db)
        elif how == "cancel":
            await knocks.cancel_unlock_request(rid, current_user_id=ME, db=db)
        elif how == "no answer":
            await db["drop_unlock_requests"].update_one(row, {"$set": {"expires_at": past}})
        else:
            await knocks.accept_unlock_request(rid, current_user_id=THEM, db=db)
            await db["drop_unlock_requests"].update_one(row, {"$set": {"refund_due_at": past}})
        await knocks.refund_silent_knocks(db)
        await knocks.refund_silent_knocks(db)
        assert await coins(db) == 10
    run(db, steps)


def test_the_same_knock_twice_at_once_costs_once(db, monkeypatch):
    async def steps():
        await knock(db)
        requester = await db["users"].find_one({"_id": ObjectId(ME)})
        requests = db["drop_unlock_requests"]

        class Racing:
            async def find_one(self, *_, **__):
                return None

            async def insert_one(self, *_):
                raise DuplicateKeyError("already there")

        class Db:
            users, coin_transactions = db["users"], db["coin_transactions"]

            def __getitem__(self, name):
                return Racing() if name == "drop_unlock_requests" else db[name]

        monkeypatch.setattr(drops, "unlock_cost_for", lambda *_: asyncio.sleep(0, 4))
        body = knocks.CreateUnlockRequestBody(target_type="user", target_id=THEM)
        r = await knocks._ask(body, {}, THEM, ME, requester, "Me", "", None, [], [], "line", Db())
        assert r["already"] and await coins(db) == 10 - COST
        assert await requests.count_documents({}) == 1
    run(db, steps)


def test_both_knocking_is_free(db):
    async def steps():
        await knock(db)
        r = await knock(db, sender=THEM, target=ME)
        assert r["mutual"] and await coins(db) == 10 and await coins(db, THEM) == 0
    run(db, steps)


def test_short_on_coins_sends_nothing(db):
    async def steps():
        with pytest.raises(HTTPException) as e:
            await knock(db)
        assert e.value.status_code == 402 and await db["drop_unlock_requests"].count_documents({}) == 0
        assert await coins(db) == 2
    run(db, steps, me={"coin_balance": 2})


@pytest.mark.parametrize("them,room", [
    ({"age_verified": False}, None), ({"is_admin": True}, None), ({"is_active": False}, None),
    ({}, {"knocks_open": False}), ({}, {"listing": "private"}),
])
def test_who_cannot_be_knocked_on(db, them, room):
    async def steps():
        if room:
            await db["chat_profiles"].insert_one({"user_id": THEM, **room})
        with pytest.raises(HTTPException) as e:
            await knock(db)
        assert e.value.status_code == 403 and await coins(db) == 10
    run(db, steps, them=them)


def test_a_block_closes_the_door(db, monkeypatch):
    async def blocked(*_):
        return True
    monkeypatch.setattr(knocks, "is_blocked_between", blocked)

    async def steps():
        with pytest.raises(HTTPException) as e:
            await knock(db)
        assert e.value.status_code == 404 and await coins(db) == 10
    run(db, steps)
