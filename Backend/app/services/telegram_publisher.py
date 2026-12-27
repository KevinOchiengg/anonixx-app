"""Posts drops to the Anonixx Telegram channel with a bot that is an admin of the channel.
Needs TELEGRAM_BOT_TOKEN (from @BotFather) and TELEGRAM_CHANNEL (@name or the channel's id)."""

import json
import logging
import os
import tempfile

import httpx

from app.config import settings
from app.services.social_post import OnSend, send_once

log = logging.getLogger(__name__)

# httpx logs every address it calls, and Telegram's hold the bot's token.
logging.getLogger("httpx").setLevel(logging.WARNING)

API = "https://api.telegram.org"
CAPTION_LIMIT = 1024
MAX_BYTES = 50 * 1024 * 1024   # the most a bot may upload


def build_text(confession: str, link: str) -> str:
    """The caption, then the drop's link, inside Telegram's limit."""
    room = CAPTION_LIMIT - len(link) - 2
    words = (confession or "").strip()
    if len(words) > room:
        words = words[:room - 1].rstrip() + "…"
    return f"{words}\n\n{link}".strip()


class TelegramPublisher:
    def __init__(self):
        self._timeout = httpx.Timeout(180.0, connect=20.0)

    def is_configured(self) -> bool:
        return bool(settings.TELEGRAM_BOT_TOKEN and settings.TELEGRAM_CHANNEL)

    async def post(self, urls: list[str], kind: str, confession: str, link: str, on_send: OnSend = None) -> dict:
        """One video, or one to ten photos."""
        if not self.is_configured():
            raise RuntimeError("Telegram isn't connected. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL.")
        text, chat = build_text(confession, link), settings.TELEGRAM_CHANNEL
        with tempfile.TemporaryDirectory(prefix="telegram-") as work:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                paths = [await self._download(client, url, os.path.join(work, str(i))) for i, url in enumerate(urls[:10])]
                files = [open(p, "rb") for p in paths]
                try:
                    if kind == "video":
                        method, data = "sendVideo", {"caption": text, "supports_streaming": "true", "width": "720", "height": "1280"}
                        parts = {"video": ("anonixx.mp4", files[0], "video/mp4")}
                    elif len(files) == 1:
                        method, data = "sendPhoto", {"caption": text}
                        parts = {"photo": ("anonixx.jpg", files[0], "image/jpeg")}
                    else:
                        method = "sendMediaGroup"
                        media = [{"type": "photo", "media": f"attach://p{i}"} for i in range(len(files))]
                        media[0]["caption"] = text
                        data = {"media": json.dumps(media)}
                        parts = {f"p{i}": (f"{i}.jpg", f, "image/jpeg") for i, f in enumerate(files)}
                    res = await send_once(client, f"{API}/bot{settings.TELEGRAM_BOT_TOKEN}/{method}", on_send=on_send,
                                          data={"chat_id": chat, **data}, files=parts)
                finally:
                    for f in files:
                        f.close()
        return self._result(res)

    @staticmethod
    async def _download(client: httpx.AsyncClient, url: str, path: str) -> str:
        size = 0
        async with client.stream("GET", url) as res:
            if res.status_code != 200:
                raise RuntimeError(f"Couldn't load the file [{res.status_code}]")
            with open(path, "wb") as f:
                async for chunk in res.aiter_bytes(1 << 18):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise RuntimeError("This video is too big for Telegram (50 MB at most).")
                    f.write(chunk)
        return path

    @staticmethod
    def _result(res: httpx.Response) -> dict:
        try:
            data = res.json()
        except ValueError:
            data = {}
        if res.status_code >= 300 or not data.get("ok"):
            raise RuntimeError(f"Telegram said no: {data.get('description') or res.status_code}")
        message = data["result"][0] if isinstance(data["result"], list) else data["result"]
        name = (message.get("chat") or {}).get("username")
        return {"post_id": str(message["message_id"]), "url": f"https://t.me/{name}/{message['message_id']}" if name else None}


telegram_publisher = TelegramPublisher()
