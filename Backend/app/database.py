from datetime import timezone
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from app.config import settings
from typing import Optional


class Database:
    client: Optional[AsyncIOMotorClient] = None
    db: Optional[AsyncIOMotorDatabase] = None


db = Database()


# Connections kept open and logged in: the database is far from the API, so opening one mid-request
# costs several round trips. The feed reads several things at once, so keep enough warm for that.
MIN_POOL_SIZE = 10


async def connect_to_mongo():
    db.client = AsyncIOMotorClient(
        # Dates come back as UTC with a time zone, so apps show them in local time.
        settings.MONGODB_URL, tz_aware=True, tzinfo=timezone.utc, minPoolSize=MIN_POOL_SIZE,
    )
    db.db = db.client[settings.DATABASE_NAME]
    try:
        await db.client.admin.command("ping")
    except Exception:
        pass


async def close_mongo_connection():
    if db.client:
        db.client.close()


async def get_database() -> AsyncIOMotorDatabase:
    if db.db is None:
        raise RuntimeError("Database not initialised. Did connect_to_mongo() run?")
    return db.db
