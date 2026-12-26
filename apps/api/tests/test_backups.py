from pathlib import Path

import pytest
from book import Book
from fastapi.testclient import TestClient

from budget_api.core.config import get_settings


def test_last_backup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, client: TestClient) -> None:
    def folder(path: Path) -> None:
        monkeypatch.setenv("BUDGET_BACKUP_DIR", str(path))
        get_settings.cache_clear()

    assert client.get("/api/v1/backup").status_code == 401
    book = Book()
    folder(tmp_path / "missing")
    assert book.get("/backup") == {"last_at": None}
    folder(tmp_path)
    for name in (
        "budget-2026-12-24-235959.dump",
        "budget-2026-12-25-062401.dump",
        "budget-2026-12-26-062401.dump.part",
        "budget-old.dump",
        "before-forecast.dump",
    ):
        (tmp_path / name).touch()
    assert book.get("/backup") == {"last_at": "2026-12-25T06:24:01Z"}
