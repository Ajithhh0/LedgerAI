"""Federal Bank account statements."""

import re
from datetime import date, datetime

from budget_api.statements.parsers.base import (
    MONEY,
    UNREADABLE,
    BankStatement,
    Line,
    LineKind,
    check,
    to_minor,
)

DAY = r"\d\d-[A-Z]{3}-\d{4}"
ENTRY = re.compile(
    rf"^({DAY}) {DAY} (?P<text>.*?) ?(?P<type>[A-Z]+) (?P<id>[A-Z]*\d+)(?: \S+)?"
    rf" (?P<amount>{MONEY}) (?P<balance>{MONEY}) (?P<side>Cr|Dr)$",
    re.IGNORECASE,
)
OPENING = re.compile(rf"^Opening Balance ({MONEY}) (Cr|Dr)$", re.IGNORECASE)
TOTALS = re.compile(rf"^GRAND TOTAL ({MONEY}) ({MONEY})$")
ACCOUNT = re.compile(r"Account Number : \d*(\d{4})\b")
PERIOD = re.compile(r"for the period \S+ to (\d{4}-\d\d-\d\d)")


def recognises(text: str) -> bool:
    return "The Federal Bank Ltd" in text and "Statement of Account for the period" in text


def parse(text: str) -> BankStatement:
    account, period = ACCOUNT.search(text), PERIOD.search(text)
    rows = [row.strip() for row in text.splitlines()]
    opening = next((found for row in rows if (found := OPENING.match(row))), None)
    totals = next((found for row in rows if (found := TOTALS.match(row))), None)
    if not (account and period and opening and totals):
        raise UNREADABLE

    balance = _signed(*opening.groups())
    money_out = money_in = 0
    lines: list[Line] = []
    references: list[str] = []
    for entry, particulars in _entries(rows):
        after = _signed(entry["balance"], entry["side"])
        amount = to_minor(entry["amount"])
        # The columns don't survive as text, but the running balance says which way the money
        # went. It also proves that each line was read right and none was missed.
        change = after - balance
        check(amount > 0 and abs(change) == amount)
        balance = after
        if change < 0:
            money_out += amount
        else:
            money_in += amount
        line, reference = _line(entry, particulars, amount, change < 0)
        refunds = [
            index
            for index, earlier in enumerate(lines)
            if reference
            and references[index] == reference
            and earlier.amount == amount
            and earlier.kind == LineKind.SPENT
            and line.kind == LineKind.CREDIT
        ]
        if refunds:
            # A payment that failed and came straight back never really happened.
            del lines[refunds[0]], references[refunds[0]]
            continue
        lines.append(line)
        references.append(reference)
    check(to_minor(totals[1]) == money_out and to_minor(totals[2]) == money_in)
    return BankStatement(
        issuer="Federal Bank",
        digits=account[1],
        # The last day it can speak for: the period may end on a day still under way.
        statement_on=max((x.occurred_on for x in lines), default=date.fromisoformat(period[1])),
        closing=balance,
        lines=lines,
    )


def _signed(amount: str, side: str) -> int:
    return to_minor(amount) if side.lower() == "cr" else -to_minor(amount)


def _entries(rows: list[str]) -> list[tuple[re.Match[str], str]]:
    """Each entry with its particulars, which wrap over the rows below it."""
    entries: list[tuple[re.Match[str], str]] = []
    wrapping = False
    for row in rows:
        if entry := ENTRY.match(row):
            entries.append((entry, entry["text"]))
            wrapping = True
        elif row.startswith(("The Federal Bank Ltd", "GRAND TOTAL")):
            wrapping = False
        elif re.match(DAY, row):
            raise UNREADABLE  # an entry in a shape not seen before
        elif wrapping:
            entry, particulars = entries[-1]
            entries[-1] = (entry, particulars + row)
    return entries


def _line(entry: re.Match[str], particulars: str, amount: int, is_out: bool) -> tuple[Line, str]:
    """The entry, and the payment reference that a refund of it would repeat."""
    head, *parts = [part.strip() for part in particulars.split("/")]
    kind = LineKind.SPENT if is_out else LineKind.CREDIT
    name = next((part for part in parts if re.search(r"[A-Za-z@]", part)), "") or head
    if "ATM" in head.upper().split():
        name = "ATM withdrawal"
    elif entry["type"].upper() == "SBINT":
        name = "Savings interest"
    elif head.upper() == "CHRG" and is_out:
        kind = LineKind.FEE
    elif head.upper().startswith("UPI"):
        # A UPI address. The part after @ is often cut short, so it can't identify anyone.
        name = name.split("@")[0].lower()
    else:
        name = name.split("\\")[-1]  # card payments: city\shop
    shop_type = parts[-1] if parts and re.fullmatch(r"\d{4}", parts[-1]) else ""
    line = Line(
        occurred_on=datetime.strptime(entry[1].title(), "%d-%b-%Y").date(),
        description=(name or "Bank transaction")[:200],
        amount=amount,
        kind=kind,
        shop_type=shop_type if "UPI" in head.upper() else "",
        reference=entry["id"],
    )
    is_upi = head.upper().startswith("UPI") and parts
    return line, parts[0] if is_upi else ""
