from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

import pytest
from book import TODAY, Book, days, new_id
from sqlalchemy import text

from budget_api.core import clock
from budget_api.core.db import get_engine
from budget_api.planning.schedule import add_months


@pytest.fixture
def book() -> Book:
    return Book()


def at(monkeypatch: pytest.MonkeyPatch, moment: datetime) -> None:
    for module in ("core.clock", "planning.limits"):
        monkeypatch.setattr(f"budget_api.{module}.now", lambda: moment)


def test_safe_to_spend_holds_back_everything_already_spoken_for(book: Book) -> None:
    bank = book.account("bank", 50_000_00)
    book.account("card", -5_000_00)
    book.commitment("income", bank, 60_000_00, TODAY + days(10))
    book.commitment("bill", bank, 12_000_00, TODAY + days(3))
    book.commitment("bill", bank, 9_999_00, TODAY + days(10))  # payday's own bills can wait
    settings = {"buffer": 3_000_00, "round_up_to": 0}
    assert book.put("/budget/settings", settings).status_code == 204
    piggy = {"id": new_id(), "name": "Trip", "monthly": 2_000_00}
    assert book.post("/piggy-banks", piggy).status_code == 200

    result = book.allowance()
    assert (result["held"], result["card_dues"]) == (50_000_00, 5_000_00)
    assert (result["bills"], result["piggy_planned"]) == (12_000_00, 2_000_00)
    assert (result["days"], result["payday_late"]) == (10, False)
    assert result["free"] == 28_000_00
    assert result["daily"] == result["left_today"] == 2_800_00

    # Filling the piggy as planned costs nothing extra: it was already held back.
    move = {"id": new_id(), "amount": 2_000_00}
    assert book.post(f"/piggy-banks/{piggy['id']}/moves", move).status_code == 200
    assert book.allowance()["free"] == 28_000_00

    book.spend(bank, 3_000_00, "groceries")
    result = book.allowance()
    assert (result["daily"], result["left_today"]) == (2_800_00, -200_00)


def test_paying_a_bill_does_not_use_up_today(book: Book) -> None:
    bank = book.account("bank", 30_000_00)
    book.commitment("income", bank, 60_000_00, TODAY + days(10))
    due = TODAY + days(2)
    rent = book.commitment("bill", bank, 10_000_00, due)
    before = book.allowance()

    paid = {"commitment_id": rent, "due_on": str(due)}
    entry = book.spend(bank, 10_000_00, "rent", **paid)
    after = book.allowance()
    assert after["left_today"] == before["left_today"]
    assert (after["bills"], after["held"]) == (0, 20_000_00)

    again = book.post("/transactions", book.entry(bank, 10_000_00, "rent", **paid))
    assert again.json()["code"] == "already_settled"

    # Correcting the amount keeps it paid; deleting it makes it due again.
    fixed = book.entry(bank, 10_500_00, "rent", **paid)
    assert book.post(f"/transactions/{entry}/replace", fixed).status_code == 200
    assert book.allowance()["bills"] == 0
    assert book.post(f"/transactions/{fixed['id']}/reverse", {"id": new_id()}).status_code == 204
    assert book.allowance() == before


def test_simultaneous_payments_settle_a_bill_once(book: Book) -> None:
    bank = book.account("bank", 30_000_00)
    rent = book.commitment("bill", bank, 10_000_00, TODAY)
    paid = {"commitment_id": rent, "due_on": str(TODAY)}
    entries = [book.entry(bank, 10_000_00, "rent", **paid) for _ in range(5)]
    with ThreadPoolExecutor(5) as pool:
        results = pool.map(lambda entry: book.post("/transactions", entry).status_code, entries)
    assert sorted(results) == [200, 409, 409, 409, 409]
    assert book.balance(bank) == 20_000_00


def test_entries_must_match_what_they_settle(book: Book) -> None:
    bank = book.account("bank", 30_000_00)
    rent = book.commitment("bill", bank, 10_000_00, TODAY)
    salary = book.commitment("income", bank, 60_000_00, TODAY)
    before_it_started = str(add_months(TODAY, -2))
    for commitment, due in ((salary, str(TODAY)), (rent, before_it_started)):
        entry = book.entry(bank, 5, commitment_id=commitment, due_on=due)
        assert book.post("/transactions", entry).status_code == 422
    entry = book.entry(bank, 5, commitment_id=rent, due_on=str(TODAY))
    assert Book().post("/transactions", entry).status_code in (404, 422)


def test_late_salary_plans_for_a_careful_week(book: Book) -> None:
    bank = book.account("bank", 7_000_00)
    due = TODAY - days(1)
    salary = book.commitment("income", bank, 60_000_00, due)
    late = book.allowance()
    assert (late["payday_late"], late["days"], late["daily"]) == (True, 7, 1_000_00)

    category = {"kind": "income", "commitment_id": salary, "due_on": str(due)}
    book.spend(bank, 60_000_00, "salary", **category)
    arrived = book.allowance()
    assert arrived["payday_late"] is False
    assert arrived["until"] == str(add_months(due, 1))


def test_a_skipped_bill_is_released_but_an_emi_is_not(book: Book) -> None:
    bank = book.account("bank", 30_000_00)
    bill = book.commitment("bill", bank, 1_000_00, TODAY)
    emi = book.commitment("emi", bank, 2_000_00, TODAY, installments=3)
    skip = {"due_on": str(TODAY)}
    assert book.allowance()["bills"] == 3_000_00
    assert book.post(f"/commitments/{bill}/skip", skip).status_code == 204
    assert book.post(f"/commitments/{bill}/skip", skip).status_code == 204
    assert book.post(f"/commitments/{emi}/skip", skip).status_code == 409
    assert book.allowance()["bills"] == 2_000_00


def test_emi_counts_down_to_its_end(book: Book) -> None:
    bank = book.account("bank", 30_000_00)
    loan = {"installments": 2, "principal": 10_000_00, "annual_rate_bp": 1200}
    emi = book.commitment("emi", bank, 5_075_12, TODAY, **loan)

    def status() -> dict[str, object]:
        return dict(next(c for c in book.get("/commitments") if c["id"] == emi))

    assert status()["installments_left"] == 2
    assert status()["ends_on"] == str(add_months(TODAY, 1))
    book.spend(bank, 5_075_12, "emi", commitment_id=emi, due_on=str(TODAY))
    after = status()
    assert after["installments_left"] == 1
    assert after["loan"] == {
        "outstanding": 5_024_88,
        "interest_left": 50_25,
        "next_interest": 50_25,
        "next_principal": 5_024_88,
    }
    last = add_months(TODAY, 1)
    book.spend(bank, 5_075_13, "emi", commitment_id=emi, due_on=str(last))
    assert (status()["installments_left"], status()["next_due_on"]) == (0, None)


def test_an_emi_smaller_than_its_interest_is_refused(book: Book) -> None:
    bank = book.account()
    body = {
        "id": new_id(),
        "kind": "emi",
        "name": "Bad loan",
        "amount": 100_00,
        "first_due_on": str(TODAY),
        "account_id": bank,
        "category_id": book.categories["emi"],
        "installments": 12,
        "principal": 1_00_000_00,
        "annual_rate_bp": 1200,
    }
    assert book.post("/commitments", body).status_code == 422


def test_raising_a_limit_takes_a_reason_and_a_day(
    book: Book, monkeypatch: pytest.MonkeyPatch
) -> None:
    bank = book.account("bank", 10_000_00)
    path = f"/limits/{book.categories['takeout']}"

    def limit() -> dict[str, object]:
        return dict(book.get("/budget")["limits"][0])

    assert book.put(path, {"id": new_id(), "amount": 1_000_00}).status_code == 204
    book.spend(bank, 950_00)
    assert (limit()["level"], limit()["spent"]) == ("warning", 950_00)

    raise_it = {"id": new_id(), "amount": 2_000_00}
    assert book.put(path, raise_it).json()["code"] == "reason_needed"
    raise_it["reason"] = "Parents are visiting this week"
    assert book.put(path, raise_it).status_code == 204
    assert limit()["amount"] == 1_000_00
    assert limit()["pending"]["amount"] == 2_000_00  # type: ignore[index]

    moment = clock.now()
    at(monkeypatch, moment + timedelta(hours=23))
    assert limit()["amount"] == 1_000_00
    # Removing a limit is the biggest raise of all, so it waits too.
    remove = {"id": new_id(), "amount": None, "reason": "I want no limit at all"}
    assert book.put(path, remove).status_code == 204
    assert limit()["pending"]["amount"] is None  # type: ignore[index]
    at(monkeypatch, moment + timedelta(hours=25))
    assert limit()["amount"] == 1_000_00  # the first request was replaced

    # Tightening is immediate, and drops the pending removal.
    assert book.put(path, {"id": new_id(), "amount": 500_00}).status_code == 204
    assert (limit()["amount"], limit()["level"], limit()["pending"]) == (500_00, "over", None)


def test_the_streak_follows_the_entries(book: Book) -> None:
    assert (book.get("/streak")["current"], book.get("/streak")["last_takeout_on"]) == (0, None)
    bank = book.account("bank", 10_000_00)
    assert book.get("/streak")["current"] == 0  # nothing is known about earlier days
    # Tea is allowed, and a first entry six days back starts the count there.
    book.spend(bank, 20_00, "tea_snacks", occurred_on=str(TODAY - days(6)))
    result = book.get("/streak")
    assert (result["current"], result["best"]) == (6, 6)
    states = [day["state"] for day in result["days"]]
    assert states == ["no_data"] * 7 + ["clean"] * 6 + ["so_far"]

    entry = book.spend(bank, 300_00, occurred_on=str(TODAY - days(2)))
    book.post(
        "/transactions",
        book.entry(bank, 50_00, kind="income", occurred_on=str(TODAY - days(1))),
    )  # a friend paying back their share is not takeout
    result = book.get("/streak")
    assert (result["current"], result["best"]) == (1, 4)
    assert result["last_takeout_on"] == str(TODAY - days(2))
    assert result["days"][-3]["state"] == "takeout"
    assert [e["id"] for e in result["days"][-3]["entries"]] == [entry]

    # Correcting the category mends it, and takeout today ends it at once.
    groceries = book.entry(bank, 300_00, "groceries", occurred_on=str(TODAY - days(2)))
    assert book.post(f"/transactions/{entry}/replace", groceries).status_code == 200
    assert book.get("/streak")["current"] == 6
    book.spend(bank, 100_00)
    result = book.get("/streak")
    assert (result["current"], result["best"]) == (0, 6)


def test_piggy_bank_money_is_real_and_kept(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    piggy = str(book.post("/piggy-banks", {"id": new_id(), "name": "Phone"}).json()["id"])
    path = f"/piggy-banks/{piggy}/moves"

    assert book.post(path, {"id": new_id(), "amount": 1_000_01}).json()["code"] == "too_much"
    put_in = {"id": new_id(), "amount": 400_00}
    for _ in range(2):  # a retry counts once
        assert book.post(path, put_in).json()["saved"] == 400_00
    assert book.balance(bank) == 1_000_00
    assert book.allowance()["free"] == 600_00

    assert book.post(path, {"id": new_id(), "amount": -100_00}).json()["code"] == "reason_needed"
    take = {"id": new_id(), "amount": -400_01, "note": "Repairs"}
    assert book.post(path, take).json()["code"] == "too_much"
    assert book.post(f"/piggy-banks/{piggy}/close", {}).status_code == 409
    take = {"id": new_id(), "amount": -400_00, "note": "Repairs"}
    assert book.post(path, take).json()["saved"] == 0
    assert book.post(f"/piggy-banks/{piggy}/close", {}).status_code == 204
    assert book.get("/piggy-banks")["items"] == []


def test_simultaneous_deposits_cannot_overcommit(book: Book) -> None:
    book.account("bank", 1_000_00)
    piggy = str(book.post("/piggy-banks", {"id": new_id(), "name": "Phone"}).json()["id"])

    def deposit(_: int) -> int:
        body = {"id": new_id(), "amount": 600_00}
        return int(book.post(f"/piggy-banks/{piggy}/moves", body).status_code)

    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(deposit, range(4))) == [200, 422, 422, 422]


def test_saving_the_leftover_uses_up_today_only(book: Book) -> None:
    bank = book.account("bank", 10_000_00)
    book.commitment("income", bank, 60_000_00, TODAY + days(10))
    book.spend(bank, 400_00, "groceries")
    left = book.allowance()["left_today"]
    assert left == 600_00
    piggy = str(book.post("/piggy-banks", {"id": new_id(), "name": "Phone"}).json()["id"])
    path = f"/piggy-banks/{piggy}/moves"
    sweep = {"id": new_id(), "amount": left, "source": "leftover"}
    assert book.post(path, sweep).status_code == 200
    after = book.allowance()
    assert (after["daily"], after["left_today"]) == (1_000_00, 0)
    assert book.post(path, sweep | {"id": new_id(), "amount": 1}).status_code == 422


def test_round_ups_follow_the_entries(book: Book) -> None:
    bank = book.account("bank", 10_000_00)
    book.put("/budget/settings", {"buffer": 0, "round_up_to": 10_00})
    entry = book.spend(bank, 42_00)
    book.spend(bank, 95_50, "groceries")
    assert book.get("/piggy-banks")["round_ups"] == 8_00 + 4_50
    book.post(f"/transactions/{entry}/reverse", {"id": new_id()})
    assert book.get("/piggy-banks")["round_ups"] == 4_50
    piggy = str(book.post("/piggy-banks", {"id": new_id(), "name": "Phone"}).json()["id"])
    save = {"id": new_id(), "amount": 4_50, "source": "round_up"}
    assert book.post(f"/piggy-banks/{piggy}/moves", save).status_code == 200
    assert book.get("/piggy-banks")["round_ups"] == 0


def test_plans_are_private(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    rent = book.commitment("bill", bank, 100_00, TODAY)
    piggy = str(book.post("/piggy-banks", {"id": new_id(), "name": "Phone"}).json()["id"])
    other = Book()
    theirs = other.account("bank", 1_000_00)
    assert other.get("/commitments") == []
    assert other.post(f"/commitments/{rent}/skip", {"due_on": str(TODAY)}).status_code == 404
    assert other.put(f"/commitments/{rent}/archived", {"archived": True}).status_code == 404
    move = {"id": new_id(), "amount": 1_00}
    assert other.post(f"/piggy-banks/{piggy}/moves", move).status_code == 404
    limit = {"id": new_id(), "amount": 1_00}
    assert other.put(f"/limits/{book.categories['takeout']}", limit).status_code == 404
    entry = other.entry(theirs, 100_00, "rent", commitment_id=rent, due_on=str(TODAY))
    assert other.post("/transactions", entry).status_code == 404


def test_deleting_a_user_removes_their_plans(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    rent = book.commitment("bill", bank, 100_00, TODAY)
    book.spend(bank, 100_00, "rent", commitment_id=rent, due_on=str(TODAY))
    book.put(f"/limits/{book.categories['takeout']}", {"id": new_id(), "amount": 1_00})
    piggy = str(book.post("/piggy-banks", {"id": new_id(), "name": "Phone"}).json()["id"])
    book.post(f"/piggy-banks/{piggy}/moves", {"id": new_id(), "amount": 1_00})
    with get_engine().begin() as connection:
        connection.execute(text("DELETE FROM users"))
        for table in ("commitments", "limit_changes", "piggy_moves", "transactions"):
            assert connection.scalar(text(f"SELECT count(*) FROM {table}")) == 0  # noqa: S608
