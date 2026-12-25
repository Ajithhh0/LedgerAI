from datetime import timedelta

import pytest
from book import TODAY, Book

from budget_api.planning.schedule import add_months

FIRST = TODAY.replace(day=1)
LAST_MONTH = add_months(FIRST, -1)


@pytest.fixture
def book() -> Book:
    return Book()


def test_where_the_money_went(book: Book) -> None:
    bank = book.account("bank", 1_00_000_00)
    first = str(FIRST)
    book.spend(bank, 95_00, note="paytm-1", occurred_on=first)
    book.spend(bank, 105_00, note="paytm-1", occurred_on=first)
    book.spend(bank, 300_00, "groceries", note="Shop", occurred_on=first)
    book.spend(bank, 7_000_00, "rent", note="Landlord", occurred_on=first)
    back = book.entry(bank, 500_00, "transport", kind="income", occurred_on=first)
    book.post("/transactions", back)

    month = book.get("/spending")
    assert month["spent"] == 95_00 + 105_00 + 300_00 + 7_000_00 - 500_00
    assert month["spent"] == book.get("/summary")["spent"]
    assert [item["spent"] for item in month["by_category"]] == [7_000_00, 300_00, 200_00, -500_00]
    # Rent would dwarf the days, so it's left out of them.
    assert month["days"][0] == {"day": first, "spent": 500_00}
    assert len(month["days"]) == TODAY.day
    assert month["places"] == [
        {"note": "Shop", "spent": 300_00, "times": 1},
        {"note": "paytm-1", "spent": 200_00, "times": 2},
    ]
    assert [entry["id"] for entry in month["paid_back"]] == [back["id"]]
    assert month["previous"] is None  # last month isn't known
    assert month["months"] == [{"month": f"{FIRST:%Y-%m}", "spent": month["spent"]}]

    rent = book.get(f"/spending?category_id={book.categories['rent']}")
    assert (rent["spent"], rent["days"][0]["spent"]) == (7_000_00, 7_000_00)
    assert [place["note"] for place in rent["places"]] == ["Landlord"]


def test_compared_with_the_same_days_last_month(book: Book) -> None:
    bank = book.account("bank", 10_000_00)
    book.spend(bank, 100_00, occurred_on=str(LAST_MONTH))
    book.spend(bank, 900_00, occurred_on=str(FIRST - timedelta(days=1)))
    book.spend(bank, 250_00, occurred_on=str(FIRST))
    now = book.get("/spending")
    whole_month = TODAY.day >= (FIRST - LAST_MONTH).days
    assert now["previous"] == (1_000_00 if whole_month else 100_00)
    assert [item["spent"] for item in now["months"]] == [1_000_00, 250_00]
    before = book.get(f"/spending?month={LAST_MONTH:%Y-%m}")
    assert (before["spent"], before["previous"]) == (1_000_00, None)
    assert len(before["days"]) == (FIRST - LAST_MONTH).days


def test_only_ones_own_part_and_own_names(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    ravi = book.post(
        "/people", {"id": "00000000-0000-4000-8000-000000000001", "name": "Ravi"}
    ).json()["id"]
    share = {"person_id": ravi, "amount": 60_00}
    book.spend(bank, 100_00, note="paytm-1", shares=[share])
    assert book.get("/spending")["places"][0]["spent"] == 40_00

    for name in ("Cantee", "Canteen"):
        body = {"note": "paytm-1", "name": name}
        assert book.put("/place-names", body).status_code == 204
    assert book.get("/place-names") == [{"note": "paytm-1", "name": "Canteen"}]
    other = Book()
    assert other.get("/place-names") == []
    empty = other.get("/spending")
    assert (empty["spent"], empty["since"], empty["places"]) == (0, None, [])
