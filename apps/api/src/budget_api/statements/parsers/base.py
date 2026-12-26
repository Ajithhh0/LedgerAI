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
    shop_type: str = ""  # merchant category code, when the bank prints one
    reference: str = ""  # the bank's own id for the line, when it prints one

    @property
    def money_in(self) -> bool:
        return self.kind in (LineKind.CREDIT, LineKind.PAYMENT)


@dataclass(frozen=True)
class CardLoan:
    """A purchase being paid off in installments, which the card's bills collect."""

    booked_on: date  # the first of the month it started in
    months: int
    paid: int  # installments billed so far, this statement's included
    monthly: int
    outstanding: int  # principal left after this statement's installment


@dataclass(frozen=True)
class CardStatement:
    issuer: str
    digits: str  # the last digits the bank prints
    statement_on: date
    due_on: date | None  # None for the month so far, before there is a bill
    total_due: int
    minimum_due: int
    # Everything owed, including EMI installments that later bills will ask for.
    closing: int
    lines: list[Line]
    loans: list[CardLoan]


@dataclass(frozen=True)
class BankStatement:
    issuer: str
    digits: str
    statement_on: date  # the day `closing` was the balance
    closing: int
    lines: list[Line]


Statement = CardStatement | BankStatement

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
