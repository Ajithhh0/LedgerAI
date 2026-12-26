"""ICICI Bank credit cards: the statement its website shows for the month so far.

It says what is owed but not when to pay, because the bill hasn't been made yet.
"""

import re
from datetime import date, datetime

from budget_api.statements.parsers.base import (
    UNREADABLE,
    CardStatement,
    Line,
    LineKind,
    check,
)

DATE = r"\d\d-\d\d-\d{4}"
AMOUNT = r"-?[\d,]+(?:\.\d{1,2})?"  # paise are left off when there are none
TITLE = re.compile(r"^My Credit Card Details for .*?\d{4,6}\*+(\d{4})$")
MADE_ON = re.compile(rf"Statement Date ({DATE})")
# The website sometimes splits the figure, as in "1 95" for 195. The totals settle any doubt.
ENTRY = re.compile(rf"^({DATE}) (.+?) (\d[\d ,]*(?:\.\d{{1,2}})?) (Dr|Cr)\. -?\d+ (\d+)$")
# "SHOP -CITY", "SHOP - CITY ST" or "Shop, CITY, IN"
CITY = re.compile(r"(?:\s*,[^,]+,\s*IN|\s+-\s*[^-]+)$")


def recognises(text: str) -> bool:
    return "My Credit Card Details for" in text and "Purchases and Other Charges" in text


def parse(text: str) -> CardStatement:
    rows = [row.strip() for row in text.splitlines()]
    try:
        digits = next(found[1] for row in rows if (found := TITLE.match(row)))
        statement_on = _date(next(found[1] for row in rows if (found := MADE_ON.search(row))))
        previous = _labelled(text, "Previous Balance")
        purchases = _labelled(text, "Purchases and Other Charges")
        cash = _labelled(text, "Cash Advances")
        credits = _labelled(text, "Payments and Other Credits")
        lines = _lines(rows)
    except (StopIteration, ValueError) as exc:
        raise UNREADABLE from exc

    # The bank's own totals prove that no line was missed or misread.
    check(sum(line.amount for line in lines if line.money_in) == credits)
    check(sum(line.amount for line in lines if not line.money_in) == purchases + cash)
    return CardStatement(
        issuer="ICICI Bank",
        digits=digits,
        statement_on=statement_on,
        due_on=None,
        total_due=0,
        minimum_due=0,
        closing=previous + purchases + cash - credits,
        lines=lines,
        loans=[],
    )


def _date(text: str) -> date:
    return datetime.strptime(text, "%d-%m-%Y").date()


def _minor(text: str) -> int:
    whole, _, part = re.sub(r"[ ,]", "", text).partition(".")
    return int(whole + part.ljust(2, "0"))


def _labelled(text: str, label: str) -> int:
    found = re.search(rf"{label} INR ({AMOUNT})(?=\s|$)", text)
    if not found:
        raise UNREADABLE
    return _minor(found[1])


def _lines(rows: list[str]) -> list[Line]:
    """Each entry, with the rest of a long name on the rows below it."""
    entries: list[tuple[re.Match[str], list[str]]] = []
    for row in rows:
        if entry := ENTRY.match(row):
            entries.append((entry, [entry[2]]))
        elif row.startswith("Transaction Date"):
            continue  # the headings, again on a new page
        elif entries:
            entries[-1][1].append(row)
    lines = []
    for entry, name in entries:
        description = " ".join(name)[:200]
        if entry[4] == "Dr":
            kind = LineKind.SPENT
        elif re.search("payment", description, re.IGNORECASE):
            kind = LineKind.PAYMENT
        else:
            kind = LineKind.CREDIT
        shop = CITY.sub("", description) if kind == LineKind.SPENT else description
        lines.append(
            Line(_date(entry[1]), shop, _minor(entry[3]), kind, reference=entry[5]),
        )
    return lines
