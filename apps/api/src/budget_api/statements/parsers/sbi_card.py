"""SBI Card credit card statements."""

import re
from datetime import date, datetime

from budget_api.statements.parsers.base import (
    MONEY,
    UNREADABLE,
    CardLoan,
    CardStatement,
    Line,
    LineKind,
    check,
    to_date,
    to_minor,
)

DAY = r"\d\d [A-Z][a-z]{2}"
ENTRY = re.compile(rf"^({DAY} \d\d) (.+?) ({MONEY}) ([A-Z]{{1,3}})$")
TAX = re.compile(rf"^([CSI]GST|UTGST) DB @ .*?({MONEY}) D$")
SUMMARY = re.compile(rf"^{' '.join([f'({MONEY})'] * 5)}$")
# Two limits, then a date: first the statement date, then the payment due date.
DATED = re.compile(rf"^{MONEY} {MONEY} ({DAY} \d{{4}})$")
DIGITS = re.compile(r"^[X\d]{4} [X\d]{4} [X\d]{4} X*(\d+)$")

# Name(9 MONTHS)(Sep.'26), last month, principal before this installment, then the installment
# and how it splits into principal and interest.
LOAN = re.compile(
    rf"^.+\((\d+) MONTHS\)\(([A-Z][a-z]{{2}})\w*\.?\s*'(\d\d)\) [A-Z][a-z]{{2}} \d\d"
    rf" ({MONEY}) ({MONEY})\(({MONEY})\+{MONEY}\)$"
)
INSTALLMENT = re.compile(r"\b(\d\d)/(\d\d)\b")


def recognises(text: str) -> bool:
    return "SBI Card" in text and "ACCOUNT SUMMARY" in text


def parse(text: str) -> CardStatement:
    rows = [row.strip() for row in text.splitlines()]
    try:
        digits = next(found[1] for row in rows if (found := DIGITS.match(row)))
        dates = [to_date(found[1]) for row in rows if (found := DATED.match(row))]
        statement_on, due_on = dates[:2]
        summary = next(found for row in rows if (found := SUMMARY.match(row)))
        total_due = _amount_after(rows, "*Total Amount Due")
        minimum_due = _amount_after(rows, "**Minimum Amount Due")
        lines = _lines(rows, statement_on)
    except (StopIteration, ValueError) as exc:
        raise UNREADABLE from exc

    previous, credits, purchases, fees, closing = (to_minor(value) for value in summary.groups())
    # The bank's own totals prove that no line was missed or misread.
    total = {kind: sum(x.amount for x in lines if x.kind == kind) for kind in LineKind}
    check(total[LineKind.CREDIT] + total[LineKind.PAYMENT] == credits)
    check(total[LineKind.SPENT] + total[LineKind.FEE] == purchases + fees)
    # The outstanding total is printed in whole rupees.
    check(abs(previous - credits + purchases + fees - closing) < 100)
    check(statement_on <= due_on and total_due <= closing)
    return CardStatement(
        issuer="SBI Card",
        digits=digits,
        statement_on=statement_on,
        due_on=due_on,
        total_due=max(0, total_due),
        minimum_due=max(0, minimum_due),
        closing=closing,
        lines=lines,
        loans=_loans(rows, closing - total_due),
    )


def _loans(rows: list[str], later: int) -> list[CardLoan]:
    """The card's EMIs, or none at all if they don't add up to what later bills will ask for."""
    # Which installment each is on is printed among the transactions, by amount and length.
    billed: dict[tuple[int, int], list[int]] = {}
    for row in rows:
        if (
            (entry := ENTRY.match(row))
            and entry[4] == "M"
            and (nth := INSTALLMENT.search(entry[2]))
        ):
            billed.setdefault((to_minor(entry[3]), int(nth[2])), []).append(int(nth[1]))
    loans = []
    for row in rows:
        if not (found := LOAN.match(row)):
            continue
        months, month, year, before, monthly, principal = found.groups()
        numbers = billed.get((to_minor(monthly), int(months)))
        if not numbers:
            return []
        loans.append(
            CardLoan(
                booked_on=datetime.strptime(f"{month} {year}", "%b %y").date(),
                months=int(months),
                paid=numbers.pop(0),
                monthly=to_minor(monthly),
                outstanding=to_minor(before) - to_minor(principal),
            )
        )
    # Both of the bank's totals are rounded to whole rupees.
    return loans if abs(sum(loan.outstanding for loan in loans) - later) <= 100 else []


def _amount_after(rows: list[str], label: str) -> int:
    """The first amount that ends a row below the label."""
    start = next(index for index, row in enumerate(rows) if row.startswith(label))
    found = (re.search(rf"(?:^| )({MONEY})$", row) for row in rows[start + 1 :])
    return to_minor(next(match[1] for match in found if match))


def _lines(rows: list[str], statement_on: date) -> list[Line]:
    lines = []
    purchases = False
    for row in rows:
        if row.startswith("TRANSACTIONS FOR "):
            purchases = True  # above this are only payments, credits and charges
        elif tax := TAX.match(row):
            lines.append(Line(statement_on, f"{tax[1]} on charges", to_minor(tax[2]), LineKind.FEE))
        elif entry := ENTRY.match(row):
            day, description, amount, code = entry.groups()
            if code == "M":
                # An installment of something already counted as spent when it was bought.
                # Its interest is a line of its own.
                continue
            if code in ("C", "T"):
                paid = description.upper().startswith("PAYMENT")
                kind = LineKind.PAYMENT if paid else LineKind.CREDIT
            elif code == "D":
                kind = LineKind.SPENT if purchases else LineKind.FEE
            else:  # loans taken on the card, which this can't account for yet
                raise UNREADABLE
            name = re.sub(r"\(EXCL TAX.*?\)|^#| IN$", "", description).strip()
            lines.append(Line(to_date(day), name, to_minor(amount), kind))
    return lines
