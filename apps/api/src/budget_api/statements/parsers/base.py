"""What every bank's parser produces, and the check each must pass."""

import re
from dataclasses import dataclass
from datetime import date, datetime
from enum import StrEnum

from budget_api.core.errors import AppError

UNREADABLE = AppError(
    422, "unreadable", "This statement couldn't be read completely, so nothing was imported."
)


class LineKind(StrEnum):
    SPENT = "spent"
    FEE = "fee"
    CREDIT = "credit"  # cashback, refunds
    PAYMENT = "payment"  # paying the card's bill


@dataclass(frozen=True)
class Line:
    occurred_on: date
    description: str
    amount: int
    kind: LineKind


@dataclass(frozen=True)
class CardStatement:
    issuer: str
    digits: str  # the last digits the bank prints
    statement_on: date
    due_on: date
    total_due: int
    minimum_due: int
    # Everything owed, including EMI installments that later bills will ask for.
    closing: int
    lines: list[Line]


MONEY = r"-?[\d,]+\.\d\d"


def to_minor(text: str) -> int:
    """ "1,010.00" as 101000. Never through floating point."""
    return int(re.sub(r"[,.]", "", text))


def to_date(text: str) -> date:
    """ "22 Dec 26" or "22 Dec 2026"."""
    year_format = "%Y" if len(text.split()[-1]) == 4 else "%y"
    return datetime.strptime(text, f"%d %b {year_format}").date()


def check(correct: bool) -> None:
    if not correct:
        raise UNREADABLE
