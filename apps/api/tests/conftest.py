import os
from collections.abc import Iterator

# Set before the app is imported, so tests can never touch real data.
os.environ["BUDGET_DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://budget:budget@127.0.0.1:5433/budget_test"
)
# Nothing listens there, so tests never wait for a real model.
os.environ["BUDGET_AI_URL"] = "http://127.0.0.1:9"

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from budget_api.core.config import get_settings
from budget_api.core.db import Base, get_engine
from budget_api.main import app


@pytest.fixture(scope="session", autouse=True)
def database() -> None:
    assert get_engine().url.database == "budget_test"
    # Browser tests share this database, and older versions can't hold everything they leave.
    with get_engine().begin() as connection:
        if connection.scalar(text("SELECT to_regclass('users')")):
            connection.execute(text("TRUNCATE users CASCADE"))
    config = Config("alembic.ini")
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    command.check(config)  # models and migrations must agree


@pytest.fixture(autouse=True)
def clean() -> Iterator[None]:
    yield
    app.dependency_overrides.clear()
    get_settings.cache_clear()
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with get_engine().begin() as connection:
        connection.execute(text(f"TRUNCATE {tables} CASCADE"))


def make_client() -> TestClient:
    return TestClient(app, headers={"X-Budget-Client": "test"})


@pytest.fixture
def client() -> TestClient:
    return make_client()
