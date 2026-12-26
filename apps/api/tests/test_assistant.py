import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from book import TODAY, Book, new_id

Answer = Callable[[dict[str, Any]], dict[str, str]]


@pytest.fixture
def book() -> Book:
    book = Book()
    assert book.http.patch("/api/v1/auth/me", json={"ai_on": True}).json()["ai_on"] is True
    return book


@pytest.fixture
def says(monkeypatch: pytest.MonkeyPatch) -> Callable[[Answer], list[str]]:
    """Make the model answer with this, and collect what it's asked."""

    def use(answer: Answer) -> list[str]:
        asked: list[str] = []

        def post(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
            asked.append(json["messages"][1]["content"])
            content = _dump(answer(json["format"]["properties"]))
            return httpx.Response(
                200, json={"message": {"content": content}}, request=httpx.Request("POST", url)
            )

        monkeypatch.setattr(httpx, "post", post)
        return asked

    return use


def _dump(value: dict[str, str]) -> str:
    return json.dumps(value)


def test_off_until_turned_on() -> None:
    book = Book()
    assert book.get("/auth/me")["ai_on"] is False
    assert book.post("/ai/shops", {"names": ["Shop"]}).json()["code"] == "ai_off"
    assert book.post("/ai/review", {"month": "2026-12"}).json()["code"] == "ai_off"


def test_whether_it_can_be_used(book: Book, monkeypatch: pytest.MonkeyPatch) -> None:
    assert book.get("/ai") == {"status": "unreachable", "model": "llama3.1:8b", "elsewhere": None}
    assert book.post("/ai/shops", {"names": ["Shop"]}).json()["code"] == "ai_unavailable"

    def installed(name: str) -> None:
        def get(url: str, timeout: float) -> httpx.Response:
            body = {"models": [{"name": name}]}
            return httpx.Response(200, json=body, request=httpx.Request("GET", url))

        monkeypatch.setattr(httpx, "get", get)

    installed("other:1b")
    assert book.get("/ai")["status"] == "no_model"
    installed("llama3.1:8b")
    assert book.get("/ai")["status"] == "ready"


def test_suggests_only_what_a_name_says(book: Book, says: Callable[[Answer], list[str]]) -> None:
    replies = {"Aster Labs": "Health", "RAVI KUMAR": "Unknown", "Odd": "Salary"}
    asked = says(lambda keys: {key: replies[key] for key in keys})
    names = ["Aster Labs", "RAVI KUMAR", "paytm-88123456", "Odd", "Aster Labs"]
    found = book.post("/ai/shops", {"names": names}).json()
    # Income isn't a choice, and a payment code isn't even asked about.
    assert found == [{"name": "Aster Labs", "category_id": book.categories["health"]}]
    assert asked == ["Paid to:\nAster Labs\nRAVI KUMAR\nOdd"]
    assert book.post("/ai/shops", {"names": ["paytm-88123456"]}).json() == []
    assert len(asked) == 1


def test_a_review_takes_no_figures_from_the_ai(
    book: Book, says: Callable[[Answer], list[str]]
) -> None:
    month = {"month": f"{TODAY:%Y-%m}"}
    assert book.post("/ai/review", month).json()["code"] == "nothing_spent"
    bank = book.account("bank", 1_00_000_00)
    book.spend(bank, 9_000_00, "rent", note="Landlord")
    for _ in range(4):
        book.spend(bank, 60_00, note="paytm-88123456")
    for _ in range(3):
        book.spend(bank, 100_00, note="Canteen")
    limit = {"id": new_id(), "amount": 500_00}
    assert book.put(f"/limits/{book.categories['takeout']}", limit).status_code < 300

    replies = {
        "fact_1": "You spent 9,540.",
        "fact_2": " Try cooking\nat home. ",
        "fact_3": "You go there three times a week.",
        "fact_4": "Slow down for the rest of the month.",
        "tip": "Cut it by half.",
    }
    asked = says(lambda keys: {key: replies[key] for key in keys})
    review = book.post("/ai/review", month).json()
    facts = review["facts"]
    assert [fact["kind"] for fact in facts] == ["total", "category", "place", "over"]
    assert [fact["amount"] for fact in facts] == [9_540_00, 540_00, 300_00, 540_00]
    assert (facts[2]["place"], facts[2]["times"], facts[3]["limit"]) == ("Canteen", 3, 500_00)
    assert [fact["comment"] for fact in facts] == [
        None,
        "Try cooking at home.",
        None,
        "Slow down for the rest of the month.",
    ]
    assert review["tip"] is None
    assert "Paid Canteen 3 times, INR 300 in all." in asked[0]

    says(lambda keys: {})
    assert book.post("/ai/review", month).json()["facts"][0]["comment"] is None
