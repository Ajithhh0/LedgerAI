"""Bills, EMIs and expected income: what is due, and what has been settled."""

from collections import defaultdict
from datetime import date
from itertools import takewhile
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError
from budget_api.ledger.models import MONEY_KINDS, Account, AccountKind, Transaction
from budget_api.ledger.queries import is_live
from budget_api.planning.models import Commitment, CommitmentKind, CommitmentSkip
from budget_api.planning.schedule import add_months, due_dates, loan_status
from budget_api.planning.schemas import (
    CommitmentDetails,
    CommitmentIn,
    CommitmentOut,
    LoanOut,
)

NOT_FOUND = AppError(404, "not_found", "That no longer exists.")

# At most one due date falls in a month, so a month identifies it even if the day moves.
Month = tuple[int, int]
Settled = dict[UUID, set[Month]]


def month_of(day: date) -> Month:
    return day.year, day.month


def schedule_of(commitment: Commitment, until: date) -> list[date]:
    dates = due_dates(commitment.first_due_on, commitment.every_months, commitment.installments)
    return list(takewhile(lambda due: due <= until, dates))


def paid_months(db: Session, user: User) -> Settled:
    rows = db.execute(
        select(Transaction.commitment_id, Transaction.due_on).where(
            Transaction.user_id == user.id, Transaction.commitment_id.is_not(None), is_live()
        )
    )
    paid: Settled = defaultdict(set)
    for commitment_id, due_on in rows:
        if commitment_id and due_on:  # the query and the database guarantee both
            paid[commitment_id].add(month_of(due_on))
    return paid


def settled_months(db: Session, user: User) -> Settled:
    """Paid or skipped."""
    settled = paid_months(db, user)
    skips = select(CommitmentSkip.commitment_id, CommitmentSkip.due_on)
    for commitment_id, due_on in db.execute(skips.where(CommitmentSkip.user_id == user.id)):
        settled[commitment_id].add(month_of(due_on))
    return settled


def active(db: Session, user: User) -> list[Commitment]:
    query = select(Commitment).where(Commitment.user_id == user.id, Commitment.archived.is_(False))
    return list(db.scalars(query.order_by(Commitment.created_at, Commitment.id)))


def unsettled(commitment: Commitment, settled: Settled, until: date) -> list[date]:
    done = settled.get(commitment.id, set())
    return [due for due in schedule_of(commitment, until) if month_of(due) not in done]


def check_settlement(
    db: Session, user: User, commitment_id: UUID, due_on: date, entry_kind: str
) -> None:
    """Refuse an entry that would pay the wrong thing, or the same thing twice."""
    # Locked, so two entries can't both settle the same due date.
    commitment = _get(db, user, commitment_id)
    expected = "income" if commitment.kind == CommitmentKind.INCOME else "expense"
    # Compared by month: the due day may have been edited while this entry sat on a phone.
    month_end = add_months(due_on.replace(day=1), 1)
    months = {month_of(due) for due in schedule_of(commitment, month_end)}
    if entry_kind != expected or month_of(due_on) not in months:
        raise AppError(422, "not_due", f"{commitment.name} isn't due then.")
    if month_of(due_on) in paid_months(db, user).get(commitment_id, set()):
        month = due_on.strftime("%B")
        raise AppError(409, "already_settled", f"{commitment.name} for {month} is already done.")


def _get(db: Session, user: User, commitment_id: UUID) -> Commitment:
    commitment = db.scalar(
        select(Commitment)
        .where(Commitment.user_id == user.id, Commitment.id == commitment_id)
        .with_for_update()
    )
    if commitment is None:
        raise NOT_FOUND
    return commitment


def _check_accounts(db: Session, user: User, kind: CommitmentKind, data: CommitmentDetails) -> None:
    accounts = select(Account.id, Account.kind).where(
        Account.user_id == user.id, Account.id.in_([data.account_id, data.category_id])
    )
    kinds = {account_id: account_kind for account_id, account_kind in db.execute(accounts)}
    wanted = AccountKind.INCOME if kind == CommitmentKind.INCOME else AccountKind.EXPENSE
    if kinds.get(data.account_id) not in MONEY_KINDS or kinds.get(data.category_id) != wanted:
        raise AppError(422, "unknown_account", "That account or category doesn't exist.")


def create(db: Session, user: User, data: CommitmentIn) -> CommitmentOut:
    _check_accounts(db, user, data.kind, data)
    commitment = Commitment(user_id=user.id, **data.model_dump(mode="python"))
    commitment.kind = data.kind.value
    try:
        with db.begin_nested():
            db.add(commitment)
    except IntegrityError as exc:
        existing = db.scalar(
            select(Commitment).where(Commitment.user_id == user.id, Commitment.id == data.id)
        )
        if existing is None:
            raise AppError(409, "id_reused", "This was already saved differently.") from exc
        commitment = existing  # a retry of the same request
    return _present(db, user, [commitment])[0]


def update(db: Session, user: User, commitment_id: UUID, data: CommitmentDetails) -> CommitmentOut:
    """Applies to what isn't paid yet. Payments already made are in the ledger and stay."""
    commitment = _get(db, user, commitment_id)
    if (commitment.kind == CommitmentKind.EMI) != (data.installments is not None):
        raise AppError(422, "bad_installments", "EMIs, and only EMIs, have installments.")
    _check_accounts(db, user, CommitmentKind(commitment.kind), data)
    for field, value in data.model_dump(mode="python").items():
        setattr(commitment, field, value)
    db.flush()
    return _present(db, user, [commitment])[0]


def set_archived(db: Session, user: User, commitment_id: UUID, archived: bool) -> CommitmentOut:
    commitment = _get(db, user, commitment_id)
    commitment.archived = archived
    db.flush()
    return _present(db, user, [commitment])[0]


def skip(db: Session, user: User, commitment_id: UUID, due_on: date) -> None:
    commitment = _get(db, user, commitment_id)
    if commitment.kind == CommitmentKind.EMI:
        raise AppError(409, "not_skippable", "An EMI has to be paid, so it can't be skipped.")
    if due_on not in schedule_of(commitment, due_on):
        raise AppError(422, "not_due", f"{commitment.name} isn't due then.")
    values = {"commitment_id": commitment_id, "due_on": due_on, "user_id": user.id}
    db.execute(insert(CommitmentSkip).values(values).on_conflict_do_nothing())


def list_all(db: Session, user: User) -> list[CommitmentOut]:
    query = select(Commitment).where(Commitment.user_id == user.id)
    commitments = list(db.scalars(query.order_by(Commitment.created_at, Commitment.id)))
    return _present(db, user, commitments)


def _present(db: Session, user: User, commitments: list[Commitment]) -> list[CommitmentOut]:
    paid, settled = paid_months(db, user), settled_months(db, user)
    today = today_in(user.timezone)
    result = []
    for item in commitments:
        # Far enough ahead to include every EMI, or the next yearly bill.
        horizon = date(
            max(today.year, item.first_due_on.year) + (60 if item.installments else 3), 1, 1
        )
        schedule = schedule_of(item, horizon)
        unpaid = [due for due in schedule if month_of(due) not in settled.get(item.id, set())]
        left, loan = None, None
        if item.installments is not None:
            done = sum(month_of(due) in paid.get(item.id, set()) for due in schedule)
            left = item.installments - done
            if item.principal is not None and item.annual_rate_bp is not None:
                status = loan_status(
                    item.principal, item.annual_rate_bp, item.amount, done, item.installments
                )
                loan = LoanOut(**vars(status))
        result.append(
            CommitmentOut.model_validate(
                {
                    **{name: getattr(item, name) for name in _STORED},
                    "next_due_on": unpaid[0] if unpaid else None,
                    "installments_left": left,
                    "ends_on": schedule[-1] if item.installments else None,
                    "loan": loan,
                }
            )
        )
    return result


_STORED = (
    *CommitmentDetails.model_fields,
    "id",
    "kind",
    "archived",
)
