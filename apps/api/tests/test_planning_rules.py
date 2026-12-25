"""The date, loan and allowance arithmetic, checked without a database."""

from datetime import date, timedelta
from itertools import islice

from hypothesis import given
from hypothesis import strategies as st

from budget_api.planning.allowance import work_out
from budget_api.planning.limits import level_of
from budget_api.planning.piggy import round_up_total
from budget_api.planning.schedule import add_months, due_dates, loan_status
from budget_api.planning.streak import count_streaks

MONEY = st.integers(0, 10**9)


def test_a_bill_due_on_the_31st_returns_to_the_31st() -> None:
    dates = islice(due_dates(date(2027, 1, 31), 1), 4)
    assert list(dates) == [
        date(2027, 1, 31),
        date(2027, 2, 28),
        date(2027, 3, 31),
        date(2027, 4, 30),
    ]
    assert add_months(date(2028, 1, 31), 1) == date(2028, 2, 29)
    assert add_months(date(2027, 1, 15), -1) == date(2026, 12, 15)


def test_known_loan() -> None:
    # ₹1,00,000 at 12% over 12 months has an EMI of ₹8,884.88.
    start = loan_status(100_000_00, 1200, 8_884_88, 0, 12)
    assert (start.next_interest, start.next_principal) == (1_000_00, 7_884_88)
    assert 6_618_00 <= start.interest_left <= 6_619_00
    assert loan_status(100_000_00, 1200, 8_884_88, 1, 12).outstanding == 92_115_12
    assert loan_status(100_000_00, 1200, 8_884_88, 12, 12).outstanding == 0


def spend_plan(**changes: int) -> dict[str, int]:
    base = {
        "held": 50_000_00,
        "card_dues": 4_000_00,
        "people_dues": 1_000_00,
        "bills": 20_000_00,
        "piggy_saved": 2_000_00,
        "piggy_planned": 1_000_00,
        "buffer": 2_000_00,
        "spent_today": 0,
        "swept_today": 0,
        "days": 20,
        "unit": 100,
    }
    return base | changes


def test_allowance_example() -> None:
    result = work_out(**spend_plan())
    assert (result.free, result.daily, result.left_today) == (20_000_00, 1_000_00, 1_000_00)


@given(held=MONEY, spent=MONEY, days=st.integers(1, 62))
def test_spending_counts_one_for_one_and_never_moves_todays_share(
    held: int, spent: int, days: int
) -> None:
    before = work_out(**spend_plan(held=held, days=days))
    after = work_out(**spend_plan(held=held - spent, spent_today=spent, days=days))
    assert after.daily == before.daily
    assert after.left_today == before.left_today - spent


@given(held=MONEY, extra=st.integers(1, 10**8), days=st.integers(2, 62))
def test_overspending_lowers_the_following_days(held: int, extra: int, days: int) -> None:
    today = work_out(**spend_plan(held=held, days=days))
    kept_to_it = work_out(**spend_plan(held=held - today.daily, days=days - 1))
    overspent = work_out(**spend_plan(held=held - today.daily - extra, days=days - 1))
    assert overspent.daily <= kept_to_it.daily


@given(held=MONEY, days=st.integers(1, 62))
def test_following_the_daily_figure_never_runs_out(held: int, days: int) -> None:
    if work_out(**spend_plan(held=held, days=days)).free < 0:
        return
    for left in range(days, 0, -1):
        held -= work_out(**spend_plan(held=held, days=left)).daily
    assert work_out(**spend_plan(held=held, days=1)).free >= 0


def test_warning_levels() -> None:
    levels = [level_of(spent, 1000) for spent in (0, 699, 700, 899, 900, 1000, 1001)]
    assert levels == ["ok", "ok", "watch", "watch", "warning", "warning", "over"]


def test_streaks() -> None:
    today = date(2027, 3, 10)

    def back(*offsets: int) -> set[date]:
        return {today - timedelta(days=n) for n in offsets}

    since = today - timedelta(days=5)
    assert count_streaks(today, set(), today) == (0, 0)
    assert count_streaks(since, set(), today) == (5, 5)  # today isn't over yet
    assert count_streaks(since, back(0), today) == (0, 5)
    assert count_streaks(since, back(1), today) == (0, 4)
    assert count_streaks(since, back(2), today) == (1, 3)


def test_round_ups() -> None:
    assert round_up_total([12_50, 20_00, 1], 10_00) == 7_50 + 0 + 9_99
    assert round_up_total([12_50], 0) == 0
