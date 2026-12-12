"""Control room: the super admin runs the agent team from here, and the agents report back.

Admins (super admin): daily numbers (Pulse) with unusual moves flagged, every agent action
on one timeline with undo, instructions to one agent or the whole team, how freely each agent
acts, a team goal, a monthly budget and a stop-all switch.

Agents (header X-Agent-Key): read a briefing before each run, log what they did, close
instructions. A stopped team or a paused agent is told to do nothing."""
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.v1 import agent_hub
from app.config import settings
from app.database import get_database
from app.dependencies import require_super_admin
from app.utils.audit import audit

router = APIRouter(tags=["Control room"])

Autonomy = Literal["ask", "tell", "silent"]
Level = Literal["done", "needs_you", "failed", "info"]
Kind = Literal["report", "action", "draft", "alert", "note"]

ROLES = {
    "chief-of-staff": "Sets the week's goals and writes your brief",
    "analyst": "Reads the numbers every morning and explains what moved",
    "growth-hacker": "Finds new ways to bring visitors in",
    "content-scout": "Writes official drops for the best hours",
    "posting-manager": "Posts approved drops on time",
    "seo-manager": "Grows Google traffic with guides and fixes",
    "tiktok-manager": "Plans TikTok videos and hooks",
    "marketing-manager": "Plans campaigns across social",
    "researcher": "Learns what users want and what rivals do",
    "product-manager": "Finds product gaps and quick wins",
    "ops-watch": "Watches uptime, errors, speed and bills",
    "qa-tester": "Uses the site like a user and reports what breaks",
    "moderator-helper": "Sorts the photo and video queue for you",
    "retention-manager": "Plans reminders that bring people back",
    "revenue-manager": "Tracks coin sales and pricing tests",
    "affiliate-manager": "Plans partner deals (on hold)",
}
RED_LIST = [
    "Move, refund or pay out money, or change prices",
    "Post on Anonixx's outside social accounts",
    "Approve adult photos or videos",
    "Delete or ban user accounts",
    "Email or message people outside Anonixx",
    "Reveal anything that could identify a user",
]
DEFAULT_AUTONOMY: Autonomy = "tell"

PULSE = [
    ("visitors", "Visitors"), ("signups", "Signups"), ("watch_minutes", "Minutes watched"), ("viewers", "Feed viewers"),
    ("drops", "Member drops"), ("official", "Official drops"), ("knocks", "Knocks"), ("linkups", "Link ups"), ("sales", "Coin sales"),
]
MIN_BASE = 5
SWING = 0.3


def _now() -> datetime:
    return datetime.now(timezone.utc)


def roster() -> list[dict]:
    return agent_hub.TEAM


def _oid(v: str) -> ObjectId:
    if not ObjectId.is_valid(v):
        raise HTTPException(400, "Bad id.")
    return ObjectId(v)


def _row(d: dict) -> dict:
    d = {**d, "id": str(d.pop("_id"))}
    for k in ("created_at", "undone_at", "resolved_at", "seen_at", "done_at"):
        if isinstance(d.get(k), datetime):
            d[k] = d[k].isoformat()
    return d


async def _config(db) -> dict:
    c = await db["control_config"].find_one({"_id": "main"}) or {}
    return {"stopped": bool(c.get("stopped")), "budget_usd": c.get("budget_usd"), "goal": c.get("goal") or "",
            "spent_usd": round(float(c.get("spent_usd") or 0), 2), "spent_month": c.get("spent_month")}


# ─── Pulse ─────────────────────────────────────────────────────

async def _day_metrics(db, day: datetime) -> dict:
    start, end = day, day + timedelta(days=1)
    span = {"created_at": {"$gte": start, "$lt": end}}
    visitors = await db["site_events"].aggregate([
        {"$match": {"type": "view", **span}}, {"$group": {"_id": "$vid"}}, {"$count": "n"},
    ]).to_list(1)
    feed = await db["feed_ab"].aggregate([
        {"$match": {"day": start.strftime("%Y-%m-%d")}}, {"$group": {"_id": None, "ms": {"$sum": "$ms"}, "v": {"$sum": 1}}},
    ]).to_list(1)
    return {
        "visitors": visitors[0]["n"] if visitors else 0,
        "signups": await db["users"].count_documents(span),
        "watch_minutes": round((feed[0]["ms"] if feed else 0) / 60000),
        "viewers": feed[0]["v"] if feed else 0,
        "drops": await db["drops"].count_documents({**span, "is_admin_drop": {"$ne": True}, "kind": {"$ne": "ad_thread"}}),
        "official": await db["drops"].count_documents({**span, "is_admin_drop": True}),
        "knocks": await db["drop_unlock_requests"].count_documents(span),
        "linkups": await db["drop_connections"].count_documents(span),
        "sales": await db["coin_purchases"].count_documents({**span, "status": "completed"}),
    }


async def pulse(db, days: int) -> dict:
    today = _now().replace(hour=0, minute=0, second=0, microsecond=0)
    labels = [(today - timedelta(days=days - 1 - i)) for i in range(days)]
    keys = [d.strftime("%Y-%m-%d") for d in labels]
    saved = {r["_id"]: r["m"] async for r in db["pulse_daily"].find({"_id": {"$in": keys[:-1]}})}
    rows = []
    for d, k in zip(labels, keys):
        if k in saved:
            rows.append(saved[k])
            continue
        m = await _day_metrics(db, d)
        if d < today:
            await db["pulse_daily"].update_one({"_id": k}, {"$set": {"m": m, "at": _now()}}, upsert=True)
        rows.append(m)
    series = {key: [r.get(key, 0) for r in rows] for key, _ in PULSE}
    return {"labels": keys, "metrics": [{"key": k, "label": l} for k, l in PULSE], "series": series, "anomalies": anomalies(series)}


def anomalies(series: dict) -> list[dict]:
    """Yesterday against the 7 days before it; small numbers are ignored."""
    out = []
    for key, label in PULSE:
        s = series.get(key) or []
        if len(s) < 9:
            continue
        last, base = s[-2], sum(s[-9:-2]) / 7
        if base < MIN_BASE:
            continue
        change = (last - base) / base
        if abs(change) >= SWING:
            out.append({"key": key, "label": label, "value": last, "avg": round(base, 1), "change": round(change * 100)})
    return sorted(out, key=lambda a: -abs(a["change"]))


@router.get("/admin/pulse", summary="Daily numbers inside Anonixx, with unusual moves flagged")
async def get_pulse(days: int = Query(30, ge=9, le=90), admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    return await pulse(db, days)


# ─── Admin: the room ───────────────────────────────────────────

@router.get("/admin/control", summary="Team, goal, switches, things waiting for you and today's numbers")
async def get_control(admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    cfg = await _config(db)
    settings_by = {s["_id"]: s async for s in db["agent_settings"].find({})}
    paused = {}
    if agent_hub._configured():
        try:
            control, _ = await agent_hub._control()
            paused = {k: bool(v.get("paused")) for k, v in control["agents"].items()}
        except HTTPException:
            pass
    last = {r["_id"]: r async for r in db["agent_activity"].aggregate([
        {"$sort": {"created_at": -1}},
        {"$group": {"_id": "$agent", "title": {"$first": "$title"}, "at": {"$first": "$created_at"}, "level": {"$first": "$level"}}},
    ])}
    open_for = {r["_id"]: r["n"] async for r in db["agent_instructions"].aggregate([
        {"$match": {"status": {"$ne": "done"}}}, {"$group": {"_id": "$to", "n": {"$sum": 1}}},
    ])}
    agents = []
    for a in roster():
        l = last.get(a["key"])
        agents.append({
            "key": a["key"], "name": a["name"], "role": ROLES.get(a["key"], ""),
            "days": a["days"], "hour": a["hour"], "minute": a["minute"], "on_demand": bool(a.get("on_demand")),
            "autonomy": (settings_by.get(a["key"]) or {}).get("autonomy", DEFAULT_AUTONOMY),
            "paused": paused.get(a["key"], False),
            "last": {"title": l["title"], "at": l["at"].isoformat(), "level": l["level"]} if l else None,
            "open": open_for.get(a["key"], 0),
        })
    since = _now() - timedelta(hours=24)
    p = await pulse(db, 9)
    return {
        "config": cfg, "agents": agents, "red_list": RED_LIST,
        "needs_you": await db["agent_activity"].count_documents({"level": "needs_you", "resolved_at": None}),
        "actions_24h": await db["agent_activity"].count_documents({"created_at": {"$gte": since}}),
        "team_open": open_for.get("team", 0),
        "linked": bool(settings.AGENT_API_KEY),
        "pulse": p,
    }


@router.get("/admin/control/activity", summary="Everything the agents did, newest first")
async def list_activity(
    agent: Optional[str] = None, level: Optional[Level] = None,
    skip: int = Query(0, ge=0), limit: int = Query(30, ge=1, le=100),
    admin_id: str = Depends(require_super_admin), db=Depends(get_database),
):
    q: dict = {}
    if agent:
        q["agent"] = agent
    if level == "needs_you":
        q.update({"level": "needs_you", "resolved_at": None})
    elif level:
        q["level"] = level
    total = await db["agent_activity"].count_documents(q)
    rows = await db["agent_activity"].find(q).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    return {"items": [_row(r) for r in rows], "total": total, "skip": skip, "limit": limit}


async def _undo(db, item: dict) -> None:
    u = item.get("undo") or {}
    kind, target = u.get("type"), u.get("id")
    if kind == "drop" and ObjectId.is_valid(target or ""):
        await db["drops"].update_one({"_id": ObjectId(target)}, {"$set": {"is_active": False, "removed_by": "agent_undo"}})
    elif kind == "scheduled" and ObjectId.is_valid(target or ""):
        await db["scheduled_drops"].delete_one({"_id": ObjectId(target), "status": {"$in": ["pending", "failed"]}})
    else:
        raise HTTPException(400, "This one can't be undone from here.")


@router.post("/admin/control/activity/{item_id}/undo", summary="Undo an agent action (hide its drop or cancel its schedule)")
async def undo_activity(item_id: str, admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    item = await db["agent_activity"].find_one({"_id": _oid(item_id)})
    if not item:
        raise HTTPException(404, "Not found.")
    if item.get("undone_at"):
        raise HTTPException(409, "Already undone.")
    await _undo(db, item)
    await db["agent_activity"].update_one({"_id": item["_id"]}, {"$set": {"undone_at": _now(), "undone_by": admin_id}})
    await audit(db, admin_id, "agent.undo", "agent_activity", item_id, {"agent": item.get("agent")})
    return {"ok": True}


class Resolve(BaseModel):
    decision: Literal["approve", "reject"]
    note: Optional[str] = Field(None, max_length=500)


@router.post("/admin/control/activity/{item_id}/resolve", summary="Answer something an agent asked you")
async def resolve_activity(item_id: str, body: Resolve, admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    res = await db["agent_activity"].update_one(
        {"_id": _oid(item_id), "level": "needs_you", "resolved_at": None},
        {"$set": {"resolved_at": _now(), "decision": body.decision, "decision_note": (body.note or "").strip() or None}},
    )
    if not res.matched_count:
        raise HTTPException(409, "Already answered.")
    return {"ok": True}


class NewInstruction(BaseModel):
    to: str = Field(..., max_length=40)
    text: str = Field(..., min_length=2, max_length=2000)


@router.get("/admin/control/instructions", summary="Instructions you gave and what the agents replied")
async def list_instructions(
    status: Literal["open", "done", "all"] = "open",
    admin_id: str = Depends(require_super_admin), db=Depends(get_database),
):
    q = {} if status == "all" else {"status": "done"} if status == "done" else {"status": {"$ne": "done"}}
    rows = await db["agent_instructions"].find(q).sort("created_at", -1).limit(100).to_list(100)
    return {"items": [_row(r) for r in rows]}


@router.post("/admin/control/instructions", summary="Tell one agent or the whole team what to do next")
async def add_instruction(body: NewInstruction, admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    if body.to != "team" and body.to not in {a["key"] for a in roster()}:
        raise HTTPException(400, "Unknown agent.")
    doc = {"to": body.to, "text": body.text.strip(), "by": admin_id, "status": "open", "seen_by": [],
           "reply": None, "created_at": _now()}
    doc["_id"] = (await db["agent_instructions"].insert_one(doc)).inserted_id
    await audit(db, admin_id, "agent.instruct", "agent", body.to)
    return _row(doc)


@router.delete("/admin/control/instructions/{ins_id}", summary="Withdraw an instruction")
async def delete_instruction(ins_id: str, admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    await db["agent_instructions"].delete_one({"_id": _oid(ins_id)})
    return {"ok": True}


class AgentSettings(BaseModel):
    autonomy: Autonomy


@router.put("/admin/control/agents/{key}", summary="How freely one agent acts")
async def set_agent(key: str, body: AgentSettings, admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    if key not in {a["key"] for a in roster()}:
        raise HTTPException(404, "Unknown agent.")
    await db["agent_settings"].update_one({"_id": key}, {"$set": {"autonomy": body.autonomy, "at": _now()}}, upsert=True)
    await audit(db, admin_id, "agent.autonomy", "agent", key, {"autonomy": body.autonomy})
    return {"ok": True}


class ConfigBody(BaseModel):
    stopped: Optional[bool] = None
    budget_usd: Optional[float] = Field(None, ge=0, le=100000)
    goal: Optional[str] = Field(None, max_length=300)


@router.put("/admin/control/config", summary="Team goal, monthly budget and the stop-all switch")
async def set_config(body: ConfigBody, admin_id: str = Depends(require_super_admin), db=Depends(get_database)):
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items()}
    if "goal" in patch:
        patch["goal"] = (patch["goal"] or "").strip()
    if not patch:
        return await _config(db)
    await db["control_config"].update_one({"_id": "main"}, {"$set": {**patch, "at": _now()}}, upsert=True)
    await audit(db, admin_id, "agent.config", "control", "main", patch)
    return await _config(db)


# ─── Agents ────────────────────────────────────────────────────

async def require_agent(x_agent_key: str = Header("")) -> None:
    if not settings.AGENT_API_KEY or not secrets.compare_digest(x_agent_key, settings.AGENT_API_KEY):
        raise HTTPException(401, "Agent key missing or wrong.")


def _agent(key: str) -> dict:
    a = next((a for a in roster() if a["key"] == key), None)
    if not a:
        raise HTTPException(404, "Unknown agent.")
    return a


@router.get("/agents/briefing/{key}", summary="What an agent reads before it starts", dependencies=[Depends(require_agent)])
async def briefing(key: str, db=Depends(get_database)):
    _agent(key)
    cfg = await _config(db)
    s = await db["agent_settings"].find_one({"_id": key}) or {}
    paused = False
    if agent_hub._configured():
        try:
            control, _ = await agent_hub._control()
            paused = bool((control["agents"].get(key) or {}).get("paused"))
        except HTTPException:
            pass
    over_budget = bool(cfg["budget_usd"]) and cfg["spent_usd"] >= cfg["budget_usd"] and cfg["spent_month"] == _now().strftime("%Y-%m")
    q = {"to": {"$in": [key, "team"]}, "status": {"$ne": "done"}}
    rows = await db["agent_instructions"].find(q).sort("created_at", 1).to_list(50)
    await db["agent_instructions"].update_many({**q, "seen_by": {"$ne": key}}, {"$addToSet": {"seen_by": key}, "$set": {"seen_at": _now()}})
    answered = await db["agent_activity"].find({"agent": key, "resolved_at": {"$ne": None}, "picked_up": {"$ne": True}}).to_list(50)
    if answered:
        await db["agent_activity"].update_many({"_id": {"$in": [r["_id"] for r in answered]}}, {"$set": {"picked_up": True}})
    p = await pulse(db, 9)
    return {
        "go": not (cfg["stopped"] or paused or over_budget),
        "why_not": "The team is stopped." if cfg["stopped"] else "You are paused." if paused else "The monthly budget is used up." if over_budget else None,
        "autonomy": s.get("autonomy", DEFAULT_AUTONOMY),
        "autonomy_means": {
            "ask": "Log every action as needs_you and wait for an answer before doing it.",
            "tell": "Act, then log what you did with an undo when you can.",
            "silent": "Act; log only reports and failures.",
        },
        "goal": cfg["goal"], "red_list": RED_LIST,
        "instructions": [{"id": str(r["_id"]), "to": r["to"], "text": r["text"], "at": r["created_at"].isoformat()} for r in rows],
        "answers": [{"id": str(r["_id"]), "title": r.get("title"), "decision": r.get("decision"), "note": r.get("decision_note")} for r in answered],
        "pulse": {"yesterday": {k: v[-2] for k, v in p["series"].items()}, "anomalies": p["anomalies"]},
    }


class Activity(BaseModel):
    agent: str
    kind: Kind = "action"
    level: Level = "done"
    title: str = Field(..., min_length=2, max_length=200)
    detail: Optional[str] = Field(None, max_length=8000)
    link: Optional[str] = Field(None, max_length=500)
    undo: Optional[dict] = None
    cost_usd: Optional[float] = Field(None, ge=0, le=1000)


@router.post("/agents/activity", summary="An agent logs what it did, found or needs", dependencies=[Depends(require_agent)])
async def log_activity(body: Activity, db=Depends(get_database)):
    _agent(body.agent)
    undo = body.undo if body.undo and body.undo.get("type") in ("drop", "scheduled") else None
    doc = {**body.model_dump(exclude={"undo", "cost_usd"}), "undo": undo, "resolved_at": None, "undone_at": None, "created_at": _now()}
    doc["_id"] = (await db["agent_activity"].insert_one(doc)).inserted_id
    if body.cost_usd:
        month = _now().strftime("%Y-%m")
        cfg = await db["control_config"].find_one({"_id": "main"}) or {}
        if cfg.get("spent_month") != month:
            await db["control_config"].update_one({"_id": "main"}, {"$set": {"spent_month": month, "spent_usd": 0}}, upsert=True)
        await db["control_config"].update_one({"_id": "main"}, {"$inc": {"spent_usd": body.cost_usd}}, upsert=True)
    return {"id": str(doc["_id"])}


class Done(BaseModel):
    agent: str
    reply: str = Field(..., min_length=1, max_length=4000)


@router.post("/agents/instructions/{ins_id}/done", summary="An agent closes an instruction with a reply", dependencies=[Depends(require_agent)])
async def finish_instruction(ins_id: str, body: Done, db=Depends(get_database)):
    _agent(body.agent)
    ins = await db["agent_instructions"].find_one({"_id": _oid(ins_id)})
    if not ins:
        raise HTTPException(404, "Not found.")
    replies = [*(ins.get("replies") or []), {"agent": body.agent, "text": body.reply.strip(), "at": _now().isoformat()}]
    done = ins["to"] != "team" or body.agent == "chief-of-staff"
    await db["agent_instructions"].update_one({"_id": ins["_id"]}, {"$set": {
        "replies": replies, "reply": body.reply.strip(), **({"status": "done", "done_at": _now()} if done else {"status": "working"}),
    }})
    return {"ok": True, "status": "done" if done else "working"}


async def ensure_indexes(db) -> None:
    await db["agent_activity"].create_index([("created_at", -1)])
    await db["agent_activity"].create_index([("agent", 1), ("created_at", -1)])
    await db["agent_activity"].create_index([("level", 1), ("resolved_at", 1)])
    await db["agent_instructions"].create_index([("status", 1), ("to", 1)])
