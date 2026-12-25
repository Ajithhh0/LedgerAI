"""Where the money went. Only reads the ledger."""

from datetime import date, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.ledger.models import Account, AccountKind, Posting, Transaction, TransactionKind
from budget_api.ledger.queries import is_live
from budget_api.ledger.service import present
from budget_api.planning.schedule import add_months
from budget_api.spending.models import PlaceName
from budget_api.spending.schemas import (
    CategorySpending,
    DaySpending,
    MonthSpending,
    Place,
    PlaceNameIn,
    PlaceNameOut,
    SpendingOut,
)

# Decided once and paid monthly. They would dwarf the days one can still do something about.
FIXED = ("rent", "emi", "bills")
TOP_PLACES = 8
MONTHS_SHOWN = 6
ONE_DAY = timedelta(days=1)


def _spending(user: User, *columns: Any) -> Any:
    """The user's own part of every live expense, and what was paid back."""
    return (
        select(*columns)
        .select_from(Posting)
        .join(Transaction, Transaction.id == Posting.transaction_id)
        .join(Account, Account.id == Posting.account_id)
        .where(
            Transaction.user_id == user.id,
            Account.kind == AccountKind.EXPENSE,
            Transaction.kind.in_((TransactionKind.EXPENSE, TransactionKind.INCOME)),
            is_live(),
        )
    )


def get_spending(db: Session, user: User, month: date, category_id: UUID | None) -> SpendingOut:
    today = today_in(user.timezone)
    start = month.replace(day=1)
    end = min(add_months(start, 1), max(start, today + ONE_DAY))
    since = db.scalar(
        select(func.min(Transaction.occurred_on)).where(
            Transaction.user_id == user.id, Transaction.kind != TransactionKind.OPENING, is_live()
        )
    )
    on = Transaction.occurred_on
    total = func.sum(Posting.amount)

    def spent(first: date, until: date) -> int:
        query = _spending(user, total).where(on >= first, on < until)
        if category_id:
            query = query.where(Account.id == category_id)
        return int(db.scalar(query) or 0)

    by_category = [
        CategorySpending(category_id=row[0], spent=int(row[1]))
        for row in db.execute(
            _spending(user, Account.id, total)
            .where(on >= start, on < end)
            .group_by(Account.id)
            .having(total != 0)
            .order_by(total.desc(), Account.id)
        )
    ]

    scope = [on >= start, on < end, Posting.amount > 0]
    scope.append(Account.id == category_id if category_id else Account.key.not_in(FIXED))
    per_day = {
        row[0]: int(row[1])
        for row in db.execute(_spending(user, on, total).where(*scope).group_by(on))
    }
    times = func.count()
    places = [
        Place(note=row[0], spent=int(row[1]), times=int(row[2]))
        for row in db.execute(
            _spending(user, Transaction.note, total, times)
            .where(*scope, Transaction.note != "")
            .group_by(Transaction.note)
            .order_by(total.desc(), Transaction.note)
            .limit(TOP_PLACES)
        )
    ]

    below_zero = [item.category_id for item in by_category if item.spent < 0]
    paid_back = db.scalars(
        select(Transaction)
        .join(Posting, Posting.transaction_id == Transaction.id)
        .where(
            Transaction.user_id == user.id,
            Posting.account_id.in_(below_zero),
            Posting.amount < 0,
            on >= start,
            on < end,
            is_live(),
        )
        .order_by(Posting.amount)
        .limit(TOP_PLACES)
    )

    before = add_months(start, -1)
    # A month still going on is compared with as many days of the last one.
    same_day = min(start, before + (end - start)) if today < add_months(start, 1) else start
    first_month = max(add_months(start, 1 - MONTHS_SHOWN), (since or start).replace(day=1))
    months = []
    while first_month <= start:
        following = add_months(first_month, 1)
        months.append(
            MonthSpending(month=f"{first_month:%Y-%m}", spent=spent(first_month, following))
        )
        first_month = following

    return SpendingOut(
        month=f"{start:%Y-%m}",
        since=since,
        spent=spent(start, end),
        previous=spent(before, same_day) if since and since <= before else None,
        by_category=by_category,
        days=[
            DaySpending(day=day, spent=per_day.get(day, 0))
            for day in (start + ONE_DAY * n for n in range((end - start).days))
        ],
        places=places,
        paid_back=present(db, user, list(paid_back)),
        months=months,
    )


def list_place_names(db: Session, user: User) -> list[PlaceNameOut]:
    names = db.scalars(
        select(PlaceName).where(PlaceName.user_id == user.id).order_by(PlaceName.note)
    )
    return [PlaceNameOut(note=item.note, name=item.name) for item in names]


def name_place(db: Session, user: User, data: PlaceNameIn) -> None:
    db.execute(
        insert(PlaceName)
        .values(user_id=user.id, note=data.note, name=data.name)
        .on_conflict_do_update(
            index_elements=[PlaceName.user_id, PlaceName.note], set_={"name": data.name}
        )
    )
