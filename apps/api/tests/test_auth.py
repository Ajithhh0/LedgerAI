from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from conftest import make_client
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from budget_api import reset_password
from budget_api.core.config import Settings, get_settings
from budget_api.core.db import get_engine
from budget_api.main import app

USER = {"email": "Asha@Example.com", "password": "correct horse", "display_name": " Asha "}
LOGIN = {"email": "asha@example.com", "password": "correct horse"}


def register(client: TestClient, **changes: str) -> None:
    assert client.post("/api/v1/auth/register", json=USER | changes).status_code == 201


def test_register_signs_in_with_indian_defaults(client: TestClient) -> None:
    register(client)
    me = client.get("/api/v1/auth/me").json()
    assert me["email"] == "asha@example.com"
    assert me["display_name"] == "Asha"
    assert (me["currency"], me["timezone"]) == ("INR", "Asia/Kolkata")
    assert "password_hash" not in me


def test_email_is_unique_ignoring_case(client: TestClient) -> None:
    register(client)
    response = client.post("/api/v1/auth/register", json=USER | {"email": "ASHA@example.com"})
    assert response.status_code == 409
    assert response.json()["code"] == "email_taken"


def test_simultaneous_registrations_create_one_account() -> None:
    def attempt(_: int) -> int:
        return int(make_client().post("/api/v1/auth/register", json=USER).status_code)

    with ThreadPoolExecutor(5) as pool:
        assert sorted(pool.map(attempt, range(5))) == [201, 409, 409, 409, 409]


def test_registration_can_be_closed(client: TestClient) -> None:
    app.dependency_overrides[get_settings] = lambda: Settings(registration_open=False)
    response = client.post("/api/v1/auth/register", json=USER)
    assert response.json()["code"] == "registration_closed"


def test_wrong_password_and_unknown_email_look_the_same(client: TestClient) -> None:
    register(client)
    other = make_client()
    wrong = other.post("/api/v1/auth/login", json=LOGIN | {"password": "nope"})
    unknown = other.post("/api/v1/auth/login", json=LOGIN | {"email": "no@example.com"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_login_is_throttled_after_repeated_failures(client: TestClient) -> None:
    register(client)
    other = make_client()
    limit = get_settings().login_max_failures
    for _ in range(limit):
        bad = other.post("/api/v1/auth/login", json=LOGIN | {"password": "nope"})
        assert bad.status_code == 401
    assert other.post("/api/v1/auth/login", json=LOGIN).status_code == 429


def test_logout_revokes_the_session_on_the_server(client: TestClient) -> None:
    register(client)
    token = client.cookies["budget_session"]
    assert client.post("/api/v1/auth/logout").status_code == 204
    stolen = make_client()
    stolen.cookies.set("budget_session", token)
    assert stolen.get("/api/v1/auth/me").status_code == 401


def test_expired_session_is_rejected(client: TestClient) -> None:
    register(client)
    with get_engine().begin() as connection:
        connection.execute(
            text("UPDATE user_sessions SET expires_at = :past"),
            {"past": datetime.now(UTC) - timedelta(seconds=1)},
        )
    assert client.get("/api/v1/auth/me").status_code == 401


def test_session_token_is_not_stored(client: TestClient) -> None:
    register(client)
    with get_engine().connect() as connection:
        stored = connection.scalar(select(text("token_hash")).select_from(text("user_sessions")))
    assert stored != client.cookies["budget_session"]


def test_cookie_flags(client: TestClient) -> None:
    def cookie(proto: str) -> str:
        headers = {"X-Forwarded-Proto": proto}
        response = client.post("/api/v1/auth/login", json=LOGIN, headers=headers)
        return str(response.headers["set-cookie"])

    register(client)
    assert "HttpOnly" in cookie("http")
    assert "SameSite=lax" in cookie("http")
    assert "Secure" not in cookie("http")
    assert "Secure" in cookie("https")


def test_writes_without_the_client_header_are_blocked() -> None:
    response = TestClient(app).post("/api/v1/auth/login", json=LOGIN)
    assert response.status_code == 403


def test_profile_update_only_affects_the_signed_in_user(client: TestClient) -> None:
    register(client)
    other = make_client()
    register(other, email="ravi@example.com", display_name="Ravi")
    updated = client.patch("/api/v1/auth/me", json={"currency": "USD"}).json()
    assert (updated["currency"], updated["display_name"]) == ("USD", "Asha")
    assert client.get("/api/v1/auth/me").json()["currency"] == "USD"
    assert other.get("/api/v1/auth/me").json()["currency"] == "INR"


def test_profile_rejects_unknown_currency_and_timezone(client: TestClient) -> None:
    register(client)
    for change in ({"currency": "XXX"}, {"timezone": "Mars/Base"}):
        assert client.patch("/api/v1/auth/me", json=change).status_code == 422


def test_reset_password_command(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    register(client)
    for _ in range(get_settings().login_max_failures):
        make_client().post("/api/v1/auth/login", json=LOGIN | {"password": "nope"})
    typed = iter(["short", "a brand new one", "a typo in it", "a brand new one", "a brand new one"])
    monkeypatch.setattr("builtins.input", lambda _: "Asha@Example.com")
    monkeypatch.setattr(reset_password, "getpass", lambda _: next(typed))
    reset_password.main()

    assert client.get("/api/v1/auth/me").status_code == 401
    assert make_client().post("/api/v1/auth/login", json=LOGIN).status_code == 401
    new = LOGIN | {"password": "a brand new one"}
    assert make_client().post("/api/v1/auth/login", json=new).status_code == 200
