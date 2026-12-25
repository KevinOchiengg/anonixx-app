"""The one request that makes a post public, shared by the social publishers.
A lost reply doesn't mean the post failed, so it is never treated as safe to send again."""

from typing import Awaitable, Callable, Optional

import httpx

CHECK_DELAYS = (5, 10, 20)   # seconds between looks for a post whose reply was lost
UNCONFIRMED = "We couldn't confirm this went live. Check the page before you post it again."

OnSend = Optional[Callable[[], Awaitable[None]]]

_NEVER_SENT = (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)


class PublishUnconfirmed(Exception):
    """The post may be live. Don't send it again without checking."""

    def __init__(self, message: str = UNCONFIRMED):
        super().__init__(message)


async def send_once(client: httpx.AsyncClient, url: str, *, on_send: OnSend = None, **kwargs) -> httpx.Response:
    """POST that publishes. Raises PublishUnconfirmed when the platform may have accepted it."""
    if on_send:
        await on_send()
    try:
        res = await client.post(url, **kwargs)
    except _NEVER_SENT:
        raise
    except httpx.TransportError as e:
        raise PublishUnconfirmed() from e
    if res.status_code >= 500:
        raise PublishUnconfirmed()
    if res.status_code < 300:
        try:
            res.json()
        except ValueError as e:
            raise PublishUnconfirmed() from e
    return res
