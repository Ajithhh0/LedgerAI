"""A short review of a month. The app works out every figure; the AI only comments on them."""

import re
from datetime import date

from sqlalchemy.orm import Session

from budget_api.assistant import model
from budget_api.assistant.schemas import Fact, ReviewOut
from budget_api.assistant.shops import is_code
from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError
from budget_api.ledger import service as ledger
from budget_api.ledger.schemas import minor_unit
from budget_api.planning.limits import list_limits
from budget_api.spending.service import FIXED, get_spending, list_place_names

OFTEN = 3
LONGEST = 240
SYSTEM = """\
You help someone in India stick to a strict monthly budget. The app has already worked out the \
facts below and shows them with their amounts. For each fact, write one short comment to show \
beside it: what it suggests about their habits, or one practical thing to try. Then write one tip \
for the coming weeks, about the fact that matters most.

Rules:
- Talk to the person as "you", in plain, friendly words, at most twenty words per comment.
- Never write a number, amount, percentage or date, not even in words. The app shows them.
- Say only what the fact supports. Don't guess why they spent, and don't invent goals, events or \
people.
- Don't rank or compare one fact with another.
- Don't praise overspending, and don't scold."""
# The app shows the figures. One in a comment could be wrong, so such a comment isn't shown.
FIGURE = re.compile(
    r"\d|[₹$€£%]|\b(rupees?|rs|per ?cent|half|twice|double|triple|quarter|third"
    r"|two|three|four|five|six|seven|eight|nine|ten|dozen|hundreds?|thousands?|lakhs?)\b",
    re.IGNORECASE,
)


def work_out(db: Session, user: User, month: date) -> list[Fact]:
    spending = get_spending(db, user, month, None)
    if spending.spent <= 0:
        raise AppError(422, "nothing_spent", "There's nothing to review in this month yet.")
    facts = [Fact(kind="total", amount=spending.spent, previous=spending.previous)]

    keys = {category.id: category.key for category in ledger.list_categories(db, user)}
    for item in spending.by_category:
        if item.spent > 0 and keys.get(item.category_id) not in FIXED:
            before = get_spending(db, user, month, item.category_id).previous
            facts.append(
                Fact(
                    kind="category",
                    amount=item.spent,
                    category_id=item.category_id,
                    previous=before,
                )
            )
            break

    names = {item.note: item.name for item in list_place_names(db, user)}
    often = [
        place
        for place in spending.places
        if place.times >= OFTEN and not is_code(names.get(place.note, place.note))
    ]
    if often:
        most = max(often, key=lambda place: place.times)
        name = names.get(most.note, most.note)
        facts.append(Fact(kind="place", amount=most.spent, place=name, times=most.times))

    # Budgets are only known as they are now, so older months aren't held against them.
    if month == today_in(user.timezone).replace(day=1):
        over = next((limit for limit in list_limits(db, user) if limit.level == "over"), None)
        if over:
            facts.append(
                Fact(
                    kind="over", amount=over.spent, category_id=over.category_id, limit=over.amount
                )
            )
    return facts


def _in_words(fact: Fact, category: str, currency: str) -> str:
    def money(minor: int) -> str:
        return f"{currency} {round(minor / minor_unit(currency)):,}"

    compared = ""
    if fact.previous is not None:
        change = fact.amount - fact.previous
        same = abs(change) * 20 <= fact.previous
        side = "about the same" if same else "more" if change > 0 else "less"
        compared = f" By the same day of the month before it was {money(fact.previous)}: {side}."
    if fact.kind == "total":
        return f"Spent {money(fact.amount)} in all.{compared}"
    if fact.kind == "category":
        return f"Most of the everyday spending was on {category}: {money(fact.amount)}.{compared}"
    if fact.kind == "place":
        return f"Paid {fact.place} {fact.times} times, {money(fact.amount)} in all."
    return (
        f"Over the budget for {category}: spent {money(fact.amount)} of {money(fact.limit or 0)}."
    )


def _allowed(comment: str | None) -> str | None:
    comment = " ".join((comment or "").split())
    return comment if 0 < len(comment) <= LONGEST and not FIGURE.search(comment) else None


def review(db: Session, user: User, month: date) -> ReviewOut:
    facts = work_out(db, user, month)
    names = {category.id: category.name for category in ledger.list_categories(db, user)}
    keys = [f"fact_{number}" for number in range(1, len(facts) + 1)]
    lines = []
    for key, fact in zip(keys, facts, strict=True):
        category = names[fact.category_id] if fact.category_id else ""
        lines.append(f"{key}: {_in_words(fact, category, user.currency)}")
    said = model.ask(SYSTEM, "\n".join(lines), dict.fromkeys([*keys, "tip"]))
    for key, fact in zip(keys, facts, strict=True):
        fact.comment = _allowed(said.get(key))
    return ReviewOut(facts=facts, tip=_allowed(said.get("tip")))
