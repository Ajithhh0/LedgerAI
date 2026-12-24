"""Date and loan arithmetic. Pure functions: no database, no clock."""

import calendar
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date
from itertools import count, islice


def add_months(day: date, months: int) -> date:
    """The same day of a later month, or that month's last day if it is shorter."""
    index = day.year * 12 + day.month - 1 + months
    year, month = index // 12, index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def due_dates(first: date, every_months: int, installments: int | None = None) -> Iterator[date]:
    """Every due date from the first. Counted from it each time, so the 31st stays the 31st."""
    steps = count() if installments is None else range(installments)
    return (add_months(first, step * every_months) for step in steps)


@dataclass(frozen=True)
class LoanStatus:
    outstanding: int
    interest_left: int
    next_interest: int
    next_principal: int


def loan_status(principal: int, annual_rate_bp: int, emi: int, paid: int, total: int) -> LoanStatus:
    """Where a reducing-balance loan stands after `paid` of `total` EMIs.

    The rate is in hundredths of a percent. The last EMI absorbs rounding.
    """
    balance = principal
    splits: list[tuple[int, int]] = []
    outstanding = principal
    for number in range(total):
        if number == paid:
            outstanding = balance
        # Rounded half up, in whole paise: yearly rate / 12 months / 10000.
        interest = (balance * annual_rate_bp + 60_000) // 120_000
        principal_part = balance if number == total - 1 else min(balance, emi - interest)
        balance -= principal_part
        splits.append((interest, principal_part))
    if paid >= total:
        return LoanStatus(0, 0, 0, 0)
    remaining = list(islice(splits, paid, None))
    return LoanStatus(
        outstanding=outstanding,
        interest_left=sum(interest for interest, _ in remaining),
        next_interest=remaining[0][0],
        next_principal=remaining[0][1],
    )


def emi_covers_interest(principal: int, annual_rate_bp: int, emi: int) -> bool:
    return emi * 120_000 > principal * annual_rate_bp
