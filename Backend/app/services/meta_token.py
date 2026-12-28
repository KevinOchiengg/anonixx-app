"""The key our Facebook and Instagram posts are signed with.

FACEBOOK_PAGE_ACCESS_TOKEN may be the key of our system user in Meta Business settings, which doesn't end when someone
changes their password. Posting needs the Page's own key, so that is fetched with it once and kept in memory."""
import httpx

from app.config import settings

GRAPH_API_BASE = "https://graph.facebook.com/v27.0"

COMMENT_PERMISSION = "pages_manage_engagement"

_page_keys: dict[str, str] = {}
_can_comment: dict[str, bool] = {}


def current() -> str:
    """The Page's key once prepare() has run; until then, the one from the settings."""
    given = settings.FACEBOOK_PAGE_ACCESS_TOKEN
    return _page_keys.get(given, given)


async def prepare() -> None:
    """Swaps the key from the settings for the Page's own. A key that is already the Page's stays as it is."""
    given = settings.FACEBOOK_PAGE_ACCESS_TOKEN
    if given in _page_keys:
        return
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.get(
            f"{GRAPH_API_BASE}/{settings.FACEBOOK_PAGE_ID}", params={"fields": "access_token", "access_token": given},
        )
    data = res.json()
    if "error" in data:
        raise RuntimeError(f"Meta refused our key: ({data['error'].get('code')}) {data['error'].get('message')}")
    _page_keys[given] = data.get("access_token") or given


async def can_comment() -> bool:
    """Whether the key from the settings may comment as the Page. False when Meta doesn't say."""
    given = settings.FACEBOOK_PAGE_ACCESS_TOKEN
    if given not in _can_comment:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                res = await client.get(f"{GRAPH_API_BASE}/me/permissions", params={"access_token": given})
            rows = res.json()["data"]
        except (httpx.HTTPError, ValueError, KeyError):
            return False
        _can_comment[given] = {"permission": COMMENT_PERMISSION, "status": "granted"} in rows
    return _can_comment[given]
