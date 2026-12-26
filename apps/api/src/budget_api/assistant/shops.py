"""Suggesting what an unknown shop sells. The user accepts or ignores each suggestion."""

import re

from sqlalchemy.orm import Session

from budget_api.assistant import model
from budget_api.assistant.schemas import ShopOut
from budget_api.auth.models import User
from budget_api.ledger import service as ledger
from budget_api.ledger.models import AccountKind

UNKNOWN = "Unknown"
HINTS = {
    "groceries": "food and household supplies to use at home",
    "takeout": "restaurants, food delivery",
    "tea_snacks": "tea shops, bakeries, juice",
    "transport": "cabs, autos, buses, trains",
    "fuel": "petrol pumps",
    "bills": "electricity, water, internet, phone",
    "rent": "house rent, hostel, PG",
    "emi": "loan repayments",
    "shopping": "clothes, electronics, household goods",
    "health": "doctors, tests, medicine, gym",
    "entertainment": "cinema, games, streaming",
    "travel": "hotels, flights, trips",
    "education": "courses, schools, books",
    "gifts": "gifts, flowers",
}
SYSTEM = """\
You sort payments from an Indian bank statement by the name of who was paid. Categories:
{categories}
- Unknown: the name is a person, a payment code, or a business whose name does not say what it sells

People are often paid directly, so a personal name such as "Arun Nair" is Unknown. So is \
"xyz-123456". Never guess: answer Unknown unless the name itself, or a brand you know, says what \
was bought."""


def is_code(name: str) -> bool:
    """Whether it's a payment code like "paytm-1234567", which says nothing about the shop."""
    return bool(re.search(r"\d{5}", name))


def suggest(db: Session, user: User, names: list[str]) -> list[ShopOut]:
    asked = [name for name in dict.fromkeys(names) if not is_code(name)]
    if not asked:
        return []
    categories = [c for c in ledger.list_categories(db, user) if c.kind == AccountKind.EXPENSE]
    lines = [f"- {c.name}: {HINTS[c.key]}" if c.key in HINTS else f"- {c.name}" for c in categories]
    ids = {c.name: c.id for c in categories}
    # Names are keys in the answer, so each one gets exactly one.
    answers = model.ask(
        SYSTEM.format(categories="\n".join(lines)),
        "Paid to:\n" + "\n".join(asked),
        {name: [*ids, UNKNOWN] for name in asked},
    )
    return [
        ShopOut(name=name, category_id=ids[answers[name]])
        for name in asked
        if answers.get(name) in ids
    ]
