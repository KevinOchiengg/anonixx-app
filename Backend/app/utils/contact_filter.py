"""Rejects phone numbers, emails and social handles in posts and comments (not in chats),
so contact only happens through Link Up. Catches casual sharing, not every trick."""
import re
from contextvars import ContextVar

_CONTACT_INFO_PATTERNS = [
    re.compile(r"[\w.+-]+@[\w-]+\.[a-z]{2,}", re.IGNORECASE),           # email
    # Spaced or bracketed @: "name @ gmail . com", "name[@]gmail(dot)com"
    re.compile(
        r"[a-z0-9._%+\-]+\s*[\(\[]?\s*@\s*[\)\]]?\s*[a-z0-9\-]+"
        r"\s*[\(\[]?\s*(?:\.|\bdot\b)\s*[\)\]]?\s*[a-z]{2,}\b",
        re.IGNORECASE,
    ),
    # Spelled-out "at": "name at gmail dot com", "name (at) gmail.com". Requires "dot" or an
    # unspaced "." plus a real TLD, so prose like "good at first. He" isn't read as an address.
    re.compile(
        r"[a-z0-9._%+\-]+\s*[\(\[]?\s*\bat\b\s*[\)\]]?\s*[a-z0-9\-]+"
        r"(?:\s*[\(\[]?\s*\bdot\b\s*[\)\]]?\s*|\.)"
        r"(?:com|net|org|co|io|me|info|biz|app|xyz|us|uk|ke|ng|za)\b",
        re.IGNORECASE,
    ),
    re.compile(r"(\+?\d[\d\-\s()]{7,}\d)"),                              # phone number
    re.compile(r"(?:^|\s)@[a-z0-9._]{2,}", re.IGNORECASE),               # @handle
    re.compile(r"\b(wa\.me|t\.me|snapchat\.com|instagram\.com|tiktok\.com|facebook\.com)\/\S+", re.IGNORECASE),
    re.compile(r"\bsnap(?:chat)?\s*[:：]\s*\S+", re.IGNORECASE),
    re.compile(r"\btelegram\s*[:：]\s*\S+", re.IGNORECASE),
    re.compile(r"\b(whatsapp|whats app)\b", re.IGNORECASE),
]

CONTACT_INFO_ERROR = (
    "Save the digits 😉 No phone numbers, emails, or socials in here — "
    "Link Up is how they actually reach you."
)


# Set per request by get_current_user_id: super admins are exempt from the contact rule everywhere.
_exempt: ContextVar[bool] = ContextVar("contacts_exempt", default=False)


def exempt_contacts(on: bool) -> None:
    _exempt.set(on)


def contacts_exempt() -> bool:
    """True inside a super admin's request."""
    return _exempt.get()


def contains_contact_info(text) -> bool:
    """True if the text looks like it contains a phone number, email or social handle."""
    if not text or _exempt.get():
        return False
    return any(p.search(text) for p in _CONTACT_INFO_PATTERNS)
