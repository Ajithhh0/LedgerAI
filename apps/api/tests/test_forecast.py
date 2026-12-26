from datetime import date, timedelta

import pytest
from book import TODAY, Book, days

from budget_api.planning.outlook import Spent, usual_week
from budget_api.planning.schedule import add_months

DAY = date(2026, 12, 26)


def week(ago: int, amount: int, note: str = "") -> Spent:
    return Spent(DAY - timedelta(days=ago * 7 + 1), amount, note)


def test_usual_weeks_ignore_one_offs() -> None:
    weeks = [week(n, amount) for n, amount in enumerate((700, 800, 900, 1000, 1100))]
    # Split up, so no single payment stands out.
    small = [Spent(w.day, w.amount // 10) for w in weeks for _ in range(10)]
    trip = week(2, 25_000, "Trip")
    since = DAY - timedelta(days=36)
    usual = usual_week([*small, trip], since, DAY)
    assert usual is not None
    assert (usual.weeks, usual.low, usual.likely, usual.high) == (5, 800, 900, 1000)
    assert usual.one_offs == [trip]
    # Today and the days before the first full week don't count.
    more = [Spent(DAY, 50), Spent(since, 50)]
    assert usual_week([*small, trip, *more], since, DAY) == usual
    assert usual_week(small, DAY - timedelta(days=20), DAY) is None
    assert usual_week([], None, DAY) is None
    nothing = usual_week([], since, DAY)
    assert nothing is not None
    assert (nothing.high, nothing.one_offs) == (0, [])


@pytest.fixture
def book() -> Book:
    return Book()


def test_forecast_to_payday_and_after(book: Book) -> None:
    bank, card = book.account("bank", 50_000_00), book.account("card", -5_000_00)
    assert book.get("/forecast")["at_payday"] is None  # nothing to go by
    payday = TODAY + days(10)
    book.commitment("income", bank, 30_000_00, payday)
    book.commitment("bill", bank, 7_000_00, TODAY + days(3))
    book.commitment("emi", bank, 2_000_00, TODAY + days(4), installments=2)
    # Seven hundred a week, in small amounts, plus a planned bill and rent that don't count.
    for ago in range(1, 29):
        book.spend(bank, 100_00, "groceries", occurred_on=str(TODAY - days(ago)))
    book.spend(bank, 9_000_00, "rent", occurred_on=str(TODAY - days(5)))

    seen = book.get("/forecast")
    assert (seen["weeks"], seen["a_day"]["likely"]) == (4, 100_00)
    held = 50_000_00 - 28 * 100_00 - 9_000_00
    assert seen["before_everyday"] == held - 5_000_00 - 9_000_00
    assert seen["at_payday"]["likely"] == seen["before_everyday"] - 10 * 100_00

    months = seen["months"]
    assert len(months) == 6
    assert (months[0]["starts_on"], months[0]["until"]) == (str(payday), str(add_months(payday, 1)))
    assert (months[0]["income"], months[0]["fixed"]) == (30_000_00, 9_000_00)
    assert months[0]["left"]["likely"] == 21_000_00 - months[0]["days"] * 100_00
    assert months[1]["fixed"] == 7_000_00  # the EMI has ended
    assert book.balance(card) == -5_000_00


def test_heavier_weeks_make_the_low_estimate(book: Book) -> None:
    bank = book.account("bank", 50_000_00)
    for ago, each in ((1, 10_00), (8, 20_00), (15, 30_00), (22, 40_00), (28, 0)):
        for _ in range(5 if each else 0):
            book.spend(bank, each, occurred_on=str(TODAY - days(ago)))
    book.spend(bank, 1_00, occurred_on=str(TODAY - days(28)))
    left = book.get("/forecast")["at_payday"]
    assert left["low"] < left["likely"] < left["high"]
    assert book.get("/forecast")["months"] == []  # no payday to count from
