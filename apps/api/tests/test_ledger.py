from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from conftest import make_client
from fastapi.testclient import TestClient
from hypothesis import given, settings
from hypothesis import strategies as st
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from budget_api.core.db import get_engine

TODAY = (datetime.now(UTC) + timedelta(hours=5, minutes=30)).date()


class Book:
    """One signed-in user, with shortcuts for the calls these tests make."""

    def __init__(self) -> None:
        self.http: TestClient = make_client()
        user = {
            "email": f"{uuid4()}@example.com",
            "password": "correct horse",
            "display_name": "Asha",
        }
        assert self.post("/auth/register", user).status_code == 201
        self.categories = {c["key"]: c["id"] for c in self.get("/categories")}

    def get(self, path: str) -> Any:
        response = self.http.get(f"/api/v1{path}")
        assert response.status_code == 200, response.text
        return response.json()

    def post(self, path: str, body: dict[str, Any]) -> Any:
        return self.http.post(f"/api/v1{path}", json=body)

    def account(self, kind: str = "bank", balance: int = 0) -> str:
        body = {"id": str(uuid4()), "kind": kind, "name": kind.title(), "balance": balance}
        response = self.post("/accounts", body)
        assert response.status_code == 200, response.text
        return str(response.json()["id"])

    def balance(self, account_id: str) -> int:
        return next(int(a["balance"]) for a in self.get("/accounts") if a["id"] == account_id)

    def entry(self, account: str, amount: int, category: str = "takeout", **extra: Any) -> Any:
        return {
            "id": str(uuid4()),
            "kind": "expense",
            "amount": amount,
            "occurred_on": str(TODAY),
            "account_id": account,
            "category_id": self.categories[category],
        } | extra

    def transfer(self, source: str, target: str, amount: int) -> Any:
        return self.entry(source, amount, kind="transfer", category_id=None, to_account_id=target)

    def items(self) -> list[Any]:
        return list(self.get("/transactions")["items"])


@pytest.fixture
def book() -> Book:
    return Book()


def total_of_all_postings() -> int:
    with get_engine().connect() as connection:
        return int(connection.scalar(text("SELECT coalesce(sum(amount), 0) FROM postings")) or 0)


def test_paying_a_card_bill_is_not_spending_twice(book: Book) -> None:
    bank, card = book.account("bank", 50_000_00), book.account("card", -1_000_00)
    assert book.post("/transactions", book.entry(card, 450_00)).status_code == 200
    assert book.balance(card) == -1_450_00
    assert book.balance(bank) == 50_000_00
    assert book.post("/transactions", book.transfer(bank, card, 1_450_00)).status_code == 200

    assert (book.balance(bank), book.balance(card)) == (48_550_00, 0)
    summary = book.get("/summary")
    assert (summary["spent"], summary["income"]) == (450_00, 0)


def test_income_and_category_totals(book: Book) -> None:
    bank = book.account()
    salary = book.entry(bank, 60_000_00, "salary", kind="income")
    for body in (salary, book.entry(bank, 40_00, "tea_snacks"), book.entry(bank, 300_00)):
        assert book.post("/transactions", body).status_code == 200
    summary = book.get("/summary")
    assert (summary["income"], summary["spent"]) == (60_000_00, 340_00)
    assert summary["by_category"] == [
        {"category_id": book.categories["takeout"], "amount": 300_00},
        {"category_id": book.categories["tea_snacks"], "amount": 40_00},
    ]
    assert [i["kind"] for i in book.items()] == ["expense", "expense", "income"]
    assert book.items()[2]["amount"] == 60_000_00


def test_sending_an_entry_again_records_it_once(book: Book) -> None:
    bank = book.account()
    entry = book.entry(bank, 120_00)
    first, second = book.post("/transactions", entry), book.post("/transactions", entry)
    assert first.json() == second.json()
    changed = book.post("/transactions", entry | {"amount": 999})
    assert changed.json()["code"] == "id_reused"
    assert book.balance(bank) == -120_00


def test_the_same_entry_sent_at_once_records_it_once(book: Book) -> None:
    bank = book.account()
    entry = book.entry(bank, 120_00)
    with ThreadPoolExecutor(6) as pool:
        statuses = [r.status_code for r in pool.map(book.post, ["/transactions"] * 6, [entry] * 6)]
    assert statuses == [200] * 6
    assert book.balance(bank) == -120_00


def test_edit_replaces_and_keeps_history(book: Book) -> None:
    bank = book.account()
    old, new = book.entry(bank, 100_00), book.entry(bank, 80_00, "groceries", note="Milk")
    book.post("/transactions", old)
    path = f"/transactions/{old['id']}/replace"
    assert book.post(path, new).status_code == 200
    assert book.post(path, new).status_code == 200  # a retry is harmless
    assert [(i["amount"], i["note"]) for i in book.items()] == [(80_00, "Milk")]
    assert book.balance(bank) == -80_00
    late = book.post(path, book.entry(bank, 70_00))
    assert late.json()["code"] == "already_changed"
    assert book.balance(bank) == -80_00
    with get_engine().connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM transactions")) == 3


def test_simultaneous_edit_and_delete_leave_one_outcome(book: Book) -> None:
    bank = book.account()
    for _ in range(5):
        old = book.entry(bank, 100_00)
        book.post("/transactions", old)
        base = f"/transactions/{old['id']}"
        with ThreadPoolExecutor(3) as pool:
            edits = [
                pool.submit(book.post, f"{base}/replace", book.entry(bank, 50_00)),
                pool.submit(book.post, f"{base}/replace", book.entry(bank, 60_00)),
                pool.submit(book.post, f"{base}/reverse", {"id": str(uuid4())}),
            ]
        saved = [e.result().json()["amount"] for e in edits[:2] if e.result().status_code == 200]
        assert len(saved) <= 1
        assert book.balance(bank) == -sum(saved)
        for item in book.items():
            book.post(f"/transactions/{item['id']}/reverse", {"id": str(uuid4())})


def test_a_failed_edit_leaves_the_original(book: Book) -> None:
    bank = book.account()
    old = book.entry(bank, 100_00)
    book.post("/transactions", old)
    bad = book.entry(bank, 80_00, category_id=str(uuid4()))
    assert book.post(f"/transactions/{old['id']}/replace", bad).status_code == 422
    assert book.balance(bank) == -100_00
    assert len(book.items()) == 1


def test_correcting_a_balance_posts_the_difference(book: Book) -> None:
    bank = book.account(balance=1_000_00)
    fix = {"id": str(uuid4()), "balance": 940_00}
    for _ in range(2):
        assert book.post(f"/accounts/{bank}/correct-balance", fix).json()["balance"] == 940_00
    assert book.items()[0]["amount"] == -60_00
    assert book.get("/summary")["spent"] == 0


def test_users_cannot_touch_each_other(book: Book) -> None:
    mine = book.account(balance=500_00)
    entry = book.entry(mine, 100_00)
    book.post("/transactions", entry)
    other = Book()
    theirs = other.account()

    assert other.items() == []
    assert other.post("/transactions", other.entry(mine, 1_00)).status_code == 422
    assert other.post("/transactions", other.transfer(theirs, mine, 1_00)).status_code == 422
    stolen_id = other.entry(theirs, 100_00, id=entry["id"])
    assert other.post("/transactions", stolen_id).status_code == 409
    reverse = other.post(f"/transactions/{entry['id']}/reverse", {"id": str(uuid4())})
    assert reverse.status_code == 404
    correct = {"id": str(uuid4()), "balance": 0}
    assert other.post(f"/accounts/{mine}/correct-balance", correct).status_code == 404
    assert book.balance(mine) == 400_00


def test_bad_entries_are_refused(book: Book) -> None:
    bank = book.account()
    tomorrow_plus = str(TODAY + timedelta(days=2))
    for change in (
        {"amount": 0},
        {"amount": -5},
        {"amount": 1.5},
        {"occurred_on": tomorrow_plus},
        {"category_id": book.categories["salary"]},
        {"category_id": bank},
        {"account_id": book.categories["groceries"]},
        {"kind": "transfer"},
        {"kind": "transfer", "category_id": None, "to_account_id": bank},
    ):
        assert book.post("/transactions", book.entry(bank, 100) | change).status_code == 422, change
    assert book.items() == []


def test_paging_covers_everything_once(book: Book) -> None:
    bank = book.account()
    for n in range(7):
        day = str(TODAY - timedelta(days=n % 3))
        book.post("/transactions", book.entry(bank, n + 1, occurred_on=day))
    seen: list[Any] = []
    cursor = ""
    while True:
        page = book.get(f"/transactions?limit=3{cursor}")
        seen += page["items"]
        if page["next_cursor"] is None:
            break
        cursor = f"&cursor={page['next_cursor']}"
    assert sorted(i["amount"] for i in seen) == list(range(1, 8))
    assert [i["occurred_on"] for i in seen] == sorted(
        (i["occurred_on"] for i in seen), reverse=True
    )


def test_currency_is_fixed_once_an_account_exists(book: Book) -> None:
    patch = book.http.patch
    assert patch("/api/v1/auth/me", json={"currency": "USD"}).status_code == 200
    book.account()
    assert patch("/api/v1/auth/me", json={"currency": "INR"}).json()["code"] == "currency_locked"
    assert patch("/api/v1/auth/me", json={"currency": "USD"}).status_code == 200


def test_database_refuses_unbalanced_or_changed_entries(book: Book) -> None:
    bank = book.account(balance=100)
    for statement in (
        "UPDATE postings SET amount = amount * 2",
        "DELETE FROM postings",
        "UPDATE transactions SET note = 'x'",
        "DELETE FROM transactions",
        "INSERT INTO postings (id, user_id, transaction_id, account_id, amount) "
        "SELECT gen_random_uuid(), user_id, transaction_id, account_id, 5 FROM postings LIMIT 1",
        "INSERT INTO transactions (id, user_id, kind, occurred_on, note, currency) "
        "SELECT gen_random_uuid(), id, 'expense', now(), '', 'INR' FROM users",
    ):
        with pytest.raises(IntegrityError), get_engine().begin() as connection:
            connection.execute(text(statement))
    assert book.balance(bank) == 100


def test_deleting_a_user_removes_their_ledger(book: Book) -> None:
    bank = book.account(balance=100)
    entry = book.entry(bank, 50)
    book.post("/transactions", entry)
    book.post(f"/transactions/{entry['id']}/reverse", {"id": str(uuid4())})
    with get_engine().begin() as connection:
        connection.execute(text("DELETE FROM users"))
        assert connection.scalar(text("SELECT count(*) FROM postings")) == 0


ACTIONS = st.lists(
    st.tuples(
        st.sampled_from(["expense", "income", "transfer", "edit", "delete", "correct", "resend"]),
        st.integers(1, 10**9),
        st.integers(0, 2),
        st.integers(0, 50),
    ),
    max_size=15,
)


@settings(max_examples=40, deadline=None)
@given(ACTIONS)
def test_any_sequence_of_actions_keeps_the_books_straight(
    actions: list[tuple[str, int, int, int]],
) -> None:
    """Compare the ledger with a simple model that just tracks balances in a dict."""
    book = Book()
    accounts = [book.account("bank"), book.account("cash"), book.account("card")]
    live: dict[str, Any] = {}
    corrections = dict.fromkeys(accounts, 0)

    def expected(account: str) -> int:
        total = corrections[account]
        for e in live.values():
            if e["account_id"] == account:
                total += e["amount"] if e["kind"] == "income" else -e["amount"]
            if e["to_account_id"] == account:
                total += e["amount"]
        return total

    for action, amount, which, pick in actions:
        account = accounts[which]
        entry = book.entry(account, amount, to_account_id=None)
        chosen = list(live)[pick % len(live)] if live else None
        if action == "income":
            entry |= {"kind": "income", "category_id": book.categories["salary"]}
        if action == "transfer":
            entry = book.transfer(account, accounts[(which + 1) % 3], amount)
        if action in ("expense", "income", "transfer"):
            assert book.post("/transactions", entry).status_code == 200
            live[entry["id"]] = entry
        elif action == "correct":
            corrections[account] += amount - expected(account)
            body = {"id": str(uuid4()), "balance": amount}
            assert book.post(f"/accounts/{account}/correct-balance", body).status_code == 200
        elif chosen and action == "edit":
            assert book.post(f"/transactions/{chosen}/replace", entry).status_code == 200
            del live[chosen]
            live[entry["id"]] = entry
        elif chosen and action == "delete":
            path = f"/transactions/{chosen}/reverse"
            assert book.post(path, {"id": str(uuid4())}).status_code == 204
            del live[chosen]
        elif chosen and action == "resend":
            assert book.post("/transactions", live[chosen]).status_code == 200

    for account in accounts:
        assert book.balance(account) == expected(account)
    assert book.get("/summary")["spent"] == sum(
        e["amount"] for e in live.values() if e["kind"] == "expense"
    )
    assert total_of_all_postings() == 0
