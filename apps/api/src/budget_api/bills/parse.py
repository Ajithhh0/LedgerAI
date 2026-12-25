"""Finding the dishes, prices and total among the words on a bill."""

import re
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal
from statistics import median

from budget_api.bills.text import Word

NUMBER = re.compile(r"^(?:₹|Rs\.?|INR)?(-?)(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?(?:/-)?$", re.I)
# The scanner garbles the last digit of some fonts' slashed zeros: "280.0ął".
GARBLED = re.compile(r"(?<=\d\.\d)[^\x00-\x7f]+(?=\s|$)")
CURRENCY = re.compile(r"(₹|\bRs\.?|\bINR)\s+(?=\d)", re.I)

GRAND = re.compile(
    r"\b(grand|net|final|bill|invoice)\s*(total|amount|amt|payable)|payable|to pay\b", re.I
)
SUBTOTAL = re.compile(r"\b(sub\s*-?\s*total|item\s*total|taxable|total\s*(before|excl))", re.I)
COUNTS = re.compile(r"\btotal\s*(qty|quantity|items?|nos)\b|\b(items?|qty)\s*[:=]", re.I)
TOTAL = re.compile(r"\btotal\b", re.I)
CHARGE = re.compile(
    r"\b([csi]?\s?gst|vat|cess|tax(es)?|service|s\.?\s?chg|charges?|delivery|pack(ing|aging)"
    r"|platform|handling|convenience|round(ed|ing)?(\s*-?\s*off)?|tip|surge)\b",
    re.I,
)
DISCOUNT = re.compile(r"\b(discount|disc|coupon|promo|offer|savings?|saved|less)\b", re.I)
ROUNDING = re.compile(r"\bround", re.I)
# Lines with numbers that aren't prices.
NOISE = re.compile(
    r"\b(gstin|gst\s*(no|in)|fssai|cin|pan|bill\s*(no|#|id)|invoice|inv|table|date|time|token|order"
    r"|kot|cashier|waiter|server|covers?|pax|tel|ph|phone|mob(ile)?|contact|hsn|sac|pin|cash|card"
    r"|upi|paid|change|tender(ed)?|balance|visa|mastercard|rupay|txn|ref|auth|thank|visit|www"
    r"|address|road|street|floor)\b",
    re.I,
)
NUMERIC_DATE = re.compile(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d|\d\d)\b")
ISO_DATE = re.compile(r"\b(20\d\d)-(\d\d)-(\d\d)\b")
NAMED_DATE = re.compile(r"\b(\d{1,2})[\s-]*([A-Za-z]{3})[a-z]*[\s,'-]*(20\d\d|\d\d)\b")
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]


@dataclass(frozen=True)
class Item:
    name: str
    amount: int


@dataclass(frozen=True)
class Bill:
    shop: str = ""
    billed_on: date | None = None
    items: list[Item] = field(default_factory=list)
    total: int | None = None
    adds_up: bool = False  # the items and charges read come to the printed total


def rows_of(words: list[Word]) -> list[list[Word]]:
    """Words on the same printed line, left to right, even when the photo is tilted."""
    if not words:
        return []
    # Longer pieces of text show the tilt best.
    longest = sorted(words, key=lambda word: word.left - word.right)[:12]
    tilt = median(word.slope for word in longest)
    level = [
        replace(word, top=word.top - tilt * word.left, bottom=word.bottom - tilt * word.left)
        for word in words
    ]
    height = median(word.bottom - word.top for word in level)

    def middle(word: Word) -> float:
        return (word.top + word.bottom) / 2

    rows: list[list[Word]] = []
    for word in sorted(level, key=middle):
        if rows and middle(word) - median(middle(other) for other in rows[-1]) < height * 0.6:
            rows[-1].append(word)
        else:
            rows.append([word])
    return [sorted(row, key=lambda word: word.left) for row in rows]


def _number(token: str) -> Decimal | None:
    found = NUMBER.match(token)
    if not found:
        return None
    sign, whole, fraction = found.groups()
    return Decimal(f"{sign}{whole.replace(',', '')}{fraction or ''}")


def _minor(amount: Decimal, unit: int) -> int:
    return int((amount * unit).to_integral_value())


def _date(text: str, today: date) -> date | None:
    if found := ISO_DATE.search(text):
        year, month, day = map(int, found.groups())
    elif found := NUMERIC_DATE.search(text):
        day, month, year = map(int, found.groups())
    elif (found := NAMED_DATE.search(text)) and found[2].lower() in MONTHS:
        day, month, year = int(found[1]), MONTHS.index(found[2].lower()) + 1, int(found[3])
    else:
        return None
    try:
        billed_on = date(year if year > 99 else 2000 + year, month, day)
    except ValueError:
        return None
    # A misread year is worse than none.
    return billed_on if 0 <= (today - billed_on).days <= 366 else None


def parse_bill(words: list[Word], today: date, unit: int) -> Bill:
    shop = ""
    billed_on: date | None = None
    items: list[Item] = []
    charges: list[int] = []
    rounding = 0
    grand: int | None = None
    plain_total: int | None = None
    closed = False  # past the list of dishes
    waiting = ""  # a name whose price is on the next line

    for row in rows_of(words):
        text = CURRENCY.sub(r"\1", " ".join(word.text for word in row)).strip()
        text = GARBLED.sub("0", text)
        billed_on = billed_on or _date(text, today)
        tokens = text.split()
        numbers: list[Decimal] = []
        while tokens and (number := _number(tokens[-1])) is not None:
            numbers.insert(0, number)
            tokens.pop()
        label = " ".join(tokens)
        # Tables print quantity and rate between the name and the amount; they may also be
        # separate words before a multiplication sign.
        label = re.sub(r"(\s+\d+(\.\d+)?)?\s*[xX\u00d7*@]$", "", label).strip(" .:-")
        letters = sum(char.isalpha() for char in label)

        if not numbers:
            if not shop and letters >= 3 and not NOISE.search(label) and not closed:
                shop = label
            elif letters >= 3 and not NOISE.search(label):
                waiting = label
            continue
        amount = _minor(numbers[-1], unit)

        if COUNTS.search(text):
            continue
        if SUBTOTAL.search(label):
            closed = True
        elif GRAND.search(label):
            closed, grand = True, amount
        elif TOTAL.search(label):
            closed = True
            plain_total = max(plain_total or 0, amount)
        elif ROUNDING.search(label):
            rounding = amount
        elif DISCOUNT.search(label):
            charges.append(-abs(amount))
        elif CHARGE.search(label) and (closed or items) and not NOISE.search(label):
            charges.append(amount)
        elif not closed and amount > 0 and not NOISE.search(text):
            name = label if letters >= 2 else waiting
            name = re.sub(r"^\d{1,3}[.)]?\s+(?=\D)", "", name)
            # Without decimals or several columns, a lone number is likelier an address or id.
            looks_priced = len(numbers) > 1 or numbers[-1].as_tuple().exponent != 0
            if name and (looks_priced or items or "₹" in text):
                items.append(Item(name[:60], amount))
        waiting = ""

    total = grand if grand is not None else plain_total
    if total is None:
        return Bill(shop[:60], billed_on, items, sum(i.amount for i in items) or None, False)
    read = sum(item.amount for item in items)
    extra = sum(charges)
    # Rounding is often printed without its sign, and some prices already include the tax.
    ways = {read + extra + rounding, read + extra - rounding, read, read + rounding}
    return Bill(shop[:60], billed_on, items, total, bool(items) and total in ways)
