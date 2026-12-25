"""Piggy banks: money set aside inside the user's own accounts."""

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError
from budget_api.ledger.models import Account, AccountKind, Posting, Transaction
from budget_api.ledger.queries import is_live
from budget_api.planning.budget import get_budget, get_settings
from budget_api.planning.models import MoveSource, PiggyBank, PiggyMove
from budget_api.planning.schedule import add_months
from budget_api.planning.schemas import (
    PiggyBanksOut,
    PiggyDetails,
    PiggyIn,
    PiggyMoveIn,
    PiggyOut,
)


def round_up_total(amounts: Iterable[int], to: int) -> int:
    """What rounding each amount up to a multiple of `to` would add."""
    return sum(-amount % to for amount in amounts) if to else 0


def _saved(db: Session, piggy_id: UUID) -> int:
    total = select(func.sum(PiggyMove.amount)).where(PiggyMove.piggy_bank_id == piggy_id)
    return int(db.scalar(total) or 0)


def _get(db: Session, user: User, piggy_id: UUID) -> PiggyBank:
    piggy = db.scalar(
        select(PiggyBank).where(PiggyBank.user_id == user.id, PiggyBank.id == piggy_id)
    )
    if piggy is None:
        raise AppError(404, "not_found", "That piggy bank no longer exists.")
    return piggy


def _out(db: Session, piggy: PiggyBank) -> PiggyOut:
    return PiggyOut(
        id=piggy.id,
        name=piggy.name,
        target=piggy.target,
        monthly=piggy.monthly,
        archived=piggy.archived,
        saved=_saved(db, piggy.id),
    )


def _round_ups_available(db: Session, user: User) -> int:
    """This month's round-ups, worked out from the entries, minus what was already moved."""
    to = get_settings(db, user).round_up_to
    start = today_in(user.timezone).replace(day=1)
    end = add_months(start, 1)
    amounts = db.scalars(
        select(Posting.amount)
        .join(Transaction, Transaction.id == Posting.transaction_id)
        .join(Account, Account.id == Posting.account_id)
        .where(
            Transaction.user_id == user.id,
            Transaction.occurred_on >= start,
            Transaction.occurred_on < end,
            Transaction.commitment_id.is_(None),
            Account.kind == AccountKind.EXPENSE,
            Posting.amount > 0,
            is_live(),
        )
    )
    moved = db.scalar(
        select(func.sum(PiggyMove.amount)).where(
            PiggyMove.user_id == user.id,
            PiggyMove.source == MoveSource.ROUND_UP,
            PiggyMove.day >= start,
        )
    )
    return max(0, round_up_total(amounts, to) - int(moved or 0))


def list_all(db: Session, user: User) -> PiggyBanksOut:
    piggies = db.scalars(
        select(PiggyBank)
        .where(PiggyBank.user_id == user.id, PiggyBank.archived.is_(False))
        .order_by(PiggyBank.created_at, PiggyBank.id)
    )
    return PiggyBanksOut(
        items=[_out(db, piggy) for piggy in piggies], round_ups=_round_ups_available(db, user)
    )


def create(db: Session, user: User, data: PiggyIn) -> PiggyOut:
    piggy = PiggyBank(user_id=user.id, **data.model_dump())
    try:
        with db.begin_nested():
            db.add(piggy)
    except IntegrityError:
        piggy = _get(db, user, data.id)  # a retry of the same request
    return _out(db, piggy)


def update(db: Session, user: User, piggy_id: UUID, data: PiggyDetails) -> PiggyOut:
    piggy = _get(db, user, piggy_id)
    for field, value in data.model_dump().items():
        setattr(piggy, field, value)
    db.flush()
    return _out(db, piggy)


def close(db: Session, user: User, piggy_id: UUID) -> None:
    db.refresh(user, with_for_update=True)
    piggy = _get(db, user, piggy_id)
    if _saved(db, piggy_id):
        raise AppError(409, "not_empty", "Take the money out first, then close it.")
    piggy.archived = True


def move(db: Session, user: User, piggy_id: UUID, data: PiggyMoveIn) -> PiggyOut:
    # One at a time per user, so two moves can't both use the same free money.
    db.refresh(user, with_for_update=True)
    piggy = _get(db, user, piggy_id)
    earlier = db.get(PiggyMove, data.id)
    if earlier is not None:
        if (earlier.piggy_bank_id, earlier.amount) != (piggy_id, data.amount):
            raise AppError(409, "id_reused", "This was already saved differently.")
        return _out(db, piggy)
    if piggy.archived:
        raise AppError(409, "closed", "This piggy bank is closed.")
    _check_move(db, user, piggy, data)
    db.add(
        PiggyMove(
            id=data.id,
            user_id=user.id,
            piggy_bank_id=piggy_id,
            amount=data.amount,
            source=data.source.value,
            note=data.note,
            day=today_in(user.timezone),
        )
    )
    db.flush()
    return _out(db, piggy)


def _check_move(db: Session, user: User, piggy: PiggyBank, data: PiggyMoveIn) -> None:
    if data.amount < 0:
        if not data.note:
            raise AppError(422, "reason_needed", "Write down what you're taking it out for.")
        if -data.amount > _saved(db, piggy.id):
            raise AppError(422, "too_much", "There isn't that much in it.")
        return
    allowance = get_budget(db, user).allowance
    if data.source == MoveSource.LEFTOVER:
        available, message = allowance.left_today, "That's more than is left for today."
    elif data.source == MoveSource.ROUND_UP:
        available, message = _round_ups_available(db, user), "Those round-ups were already saved."
    else:
        # Money planned for piggy banks is held back already, so it can be used here.
        available = allowance.free + allowance.piggy_planned
        message = "That's more than you have free until payday."
    if data.amount > available:
        raise AppError(422, "too_much", message)
