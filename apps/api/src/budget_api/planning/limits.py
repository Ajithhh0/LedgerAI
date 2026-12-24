"""Monthly category limits. Tightening is instant; loosening takes a reason and a day."""

import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import now, today_in
from budget_api.core.errors import AppError
from budget_api.ledger.models import Account, AccountKind
from budget_api.ledger.schemas import minor_unit
from budget_api.ledger.service import month_summary
from budget_api.planning.models import LimitChange
from budget_api.planning.schemas import LimitIn, LimitOut, PendingLimit

COOLING_OFF = timedelta(hours=24)
MIN_REASON = 10


def level_of(spent: int, limit: int) -> Literal["ok", "watch", "warning", "over"]:
    """Warn at 70% and 90%. Reaching the limit exactly is the last warning; past it is over."""
    if spent > limit:
        return "over"
    if spent * 10 >= limit * 9:
        return "warning"
    return "watch" if spent * 10 >= limit * 7 else "ok"


def _changes(db: Session, user: User, category_id: UUID | None = None) -> list[LimitChange]:
    query = select(LimitChange).where(
        LimitChange.user_id == user.id, LimitChange.cancelled_at.is_(None)
    )
    if category_id is not None:
        query = query.where(LimitChange.category_id == category_id)
    return list(db.scalars(query.order_by(LimitChange.effective_at, LimitChange.requested_at)))


def _split(
    changes: list[LimitChange], at: datetime
) -> tuple[LimitChange | None, LimitChange | None]:
    """The change in effect, and the one still waiting."""
    in_effect = [change for change in changes if change.effective_at <= at]
    waiting = [change for change in changes if change.effective_at > at]
    return (in_effect[-1] if in_effect else None), (waiting[-1] if waiting else None)


def change_limit(db: Session, user: User, category_id: UUID, data: LimitIn) -> None:
    # Locking the category makes simultaneous changes to its limit take turns.
    category = db.scalar(
        select(Account)
        .where(
            Account.user_id == user.id,
            Account.id == category_id,
            Account.kind == AccountKind.EXPENSE,
        )
        .with_for_update()
    )
    if category is None:
        raise AppError(404, "not_found", "That category no longer exists.")
    earlier = db.get(LimitChange, data.id)
    if earlier is not None:
        if earlier.user_id == user.id and earlier.amount == data.amount:
            return  # a retry
        raise AppError(409, "id_reused", "This change was already saved differently.")

    at = now()
    changes = _changes(db, user, category_id)
    current, _ = _split(changes, at)
    limit = current.amount if current else None
    for change in changes:
        if change.effective_at > at:
            change.cancelled_at = at  # a newer decision replaces a waiting one
    if limit == data.amount:
        return
    loosens = limit is not None and (data.amount is None or data.amount > limit)
    if loosens and len(data.reason) < MIN_REASON:
        raise AppError(422, "reason_needed", "Write down why you need this, in a few words.")
    db.add(
        LimitChange(
            id=data.id,
            user_id=user.id,
            category_id=category_id,
            amount=data.amount,
            reason=data.reason,
            requested_at=at,
            effective_at=at + COOLING_OFF if loosens else at,
        )
    )


def cancel_pending(db: Session, user: User, category_id: UUID) -> None:
    at = now()
    for change in _changes(db, user, category_id):
        if change.effective_at > at:
            change.cancelled_at = at


def list_limits(db: Session, user: User) -> list[LimitOut]:
    at, today = now(), today_in(user.timezone)
    spent = {
        total.category_id: total.amount for total in month_summary(db, user, today).by_category
    }
    by_category: dict[UUID, list[LimitChange]] = defaultdict(list)
    for change in _changes(db, user):
        by_category[change.category_id].append(change)
    unit = minor_unit(user.currency)
    result = []
    for category_id, changes in by_category.items():
        current, waiting = _split(changes, at)
        if current is None or current.amount is None:
            continue
        used = spent.get(category_id, 0)
        result.append(
            LimitOut(
                category_id=category_id,
                amount=current.amount,
                spent=used,
                level=level_of(used, current.amount),
                per_day=max(0, current.amount - used) // _days_left(today) // unit * unit,
                pending=PendingLimit(
                    amount=waiting.amount,
                    reason=waiting.reason,
                    effective_at=waiting.effective_at,
                )
                if waiting
                else None,
            )
        )
    return sorted(result, key=lambda limit: limit.spent / limit.amount, reverse=True)


def _days_left(today: date) -> int:
    return calendar.monthrange(today.year, today.month)[1] - today.day + 1
