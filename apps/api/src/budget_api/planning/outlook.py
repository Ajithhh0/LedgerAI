"""What a month's spending usually comes to. Pure arithmetic, so it can be tested on its own."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from statistics import median, quantiles

WEEK = timedelta(days=7)
MAX_WEEKS = 12
MIN_WEEKS = 3


@dataclass(frozen=True)
class Spent:
    day: date
    amount: int
    note: str = ""


@dataclass(frozen=True)
class Usual:
    """Spending in a quieter, a usual and a heavier week, and what was left out as unusual."""

    weeks: int
    low: int
    likely: int
    high: int
    one_offs: list[Spent]


def whole_weeks(since: date | None, today: date) -> int:
    """Full weeks up to yesterday, since records began."""
    return min(MAX_WEEKS, max(0, (today - since).days // 7)) if since else 0


def usual_week(spent: Sequence[Spent], since: date | None, today: date) -> Usual | None:
    """None until there are enough weeks to tell a usual one.

    Uses quarters rather than an average, so one strange week doesn't move it. A payment
    larger than half a middling week is a one-off: a trip, a deposit. It isn't expected again.
    """
    weeks = whole_weeks(since, today)
    if weeks < MIN_WEEKS:
        return None

    def totals(items: Sequence[Spent]) -> list[int]:
        result = [0] * weeks
        for item in items:
            week = (today - timedelta(days=1) - item.day) // WEEK
            if 0 <= week < weeks:
                result[week] += item.amount
        return result

    recent = [item for item in spent if today - WEEK * weeks <= item.day < today]
    large = median(totals(recent)) / 2
    one_offs = [item for item in recent if large and item.amount > large]
    low, likely, high = quantiles(
        totals([item for item in recent if item not in one_offs]), n=4, method="inclusive"
    )
    return Usual(
        weeks=weeks,
        low=round(low),
        likely=round(likely),
        high=round(high),
        one_offs=sorted(one_offs, key=lambda item: -item.amount),
    )
