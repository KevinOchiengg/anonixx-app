import pytest

from app.utils import r2_storage


@pytest.fixture(autouse=True)
def no_real_storage(monkeypatch):
    """A developer's .env points at the live file storage, so tests never reach it."""
    def refuse():
        raise RuntimeError("Tests can't use the real file storage.")

    monkeypatch.setattr(r2_storage, "is_configured", lambda: False)
    monkeypatch.setattr(r2_storage, "_client", refuse)
