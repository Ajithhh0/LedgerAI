"""How much is likely to be left at payday, and in the months after."""

from collections.abc import Iterable
from datetime import date
from itertools import pairwise, takewhile

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.ledger.models import Account, AccountKind, Posting, Transaction, TransactionKind
from budget_api.ledger.queries import is_live
from budget_api.planning import commitments
from budget_api.planning.budget import find_cycle, get_budget
from budget_api.planning.models import Commitment, CommitmentKind
from budget_api.planning.outlook import MIN_WEEKS, Spent, Usual, usual_week, whole_weeks
from budget_api.planning.schedule import add_months, due_dates
from budget_api.planning.schemas import ForecastMonthOut, ForecastOut, OneOffOut, RangeOut
from budget_api.spending.service import FIXED
from budget_api.statements.service import loan_dues

MONTHS_AHEAD = 6


def get_forecast(db: Session, user: User) -> ForecastOut:
    budget = get_budget(db, user)
    today, now = budget.today, budget.allowance
    since, spent = _everyday(db, user)
    usual = usual_week(spent, since, today)

    active = commitments.active(db, user)
    settled = commitments.settled_months(db, user)
    cycle = find_cycle(today, active, settled)
    starts = [cycle.until]
    if payday := cycle.payday:
        coming = due_dates(payday.first_due_on, payday.every_months, payday.installments)
        horizon = add_months(cycle.until, payday.every_months * (MONTHS_AHEAD + 2))
        later = [day for day in takewhile(lambda d: d <= horizon, coming) if day > cycle.until]
        starts += later[:MONTHS_AHEAD]
    plans = {item.id: commitments.unsettled(item, settled, starts[-1]) for item in active}
    card_emis = loan_dues(db, user)

    def planned(kinds: Iterable[CommitmentKind], first: date, until: date) -> int:
        return sum(
            item.amount
            for item in active
            if CommitmentKind(item.kind) in kinds
            for due in plans[item.id]
            if first <= _arrives(item, due, cycle.payday, cycle.until) < until
        )

    def emis(first: date, until: date) -> int:
        return sum(amount for due, amount in card_emis if first <= due < until)

    def left(before: int, days: int) -> RangeOut | None:
        if usual is None:
            return None
        return RangeOut(
            low=before - usual.high * days // 7,
            likely=before - usual.likely * days // 7,
            high=before - usual.low * days // 7,
        )

    # Everything owed now is treated as paid by payday. Savings and the buffer are still there.
    before_payday = (
        now.held
        - now.card_dues
        - now.people_dues
        - now.bills
        - emis(today, cycle.until)
        + planned([CommitmentKind.INCOME], today, cycle.until)
    )
    months = []
    for first, until in pairwise(starts):
        income = planned([CommitmentKind.INCOME], first, until)
        fixed = planned([CommitmentKind.BILL, CommitmentKind.EMI], first, until) + emis(
            first, until
        )
        days = (until - first).days
        months.append(
            ForecastMonthOut(
                starts_on=first,
                until=until,
                days=days,
                income=income,
                fixed=fixed,
                left=left(income - fixed, days),
            )
        )
    return ForecastOut(
        until=cycle.until,
        payday_name=cycle.payday.name if cycle.payday else None,
        days=now.days,
        before_everyday=before_payday,
        at_payday=left(before_payday, now.days),
        weeks=whole_weeks(since, today),
        weeks_needed=MIN_WEEKS,
        a_day=_a_day(usual),
        one_offs=[
            OneOffOut(occurred_on=item.day, note=item.note, amount=item.amount)
            for item in (usual.one_offs if usual else [])
        ],
        months=months,
    )


def _arrives(item: Commitment, due: date, payday: Commitment | None, until: date) -> date:
    """A late salary is expected when the current stretch ends, not in the past."""
    return max(due, until) if payday and item.id == payday.id else due


def _a_day(usual: Usual | None) -> RangeOut | None:
    if usual is None:
        return None
    return RangeOut(low=usual.low // 7, likely=usual.likely // 7, high=usual.high // 7)


def _everyday(db: Session, user: User) -> tuple[date | None, list[Spent]]:
    """The first day on record, and all spending that isn't a planned or monthly payment."""
    since = db.scalar(
        select(func.min(Transaction.occurred_on)).where(
            Transaction.user_id == user.id,
            Transaction.kind.in_(
                (TransactionKind.EXPENSE, TransactionKind.INCOME, TransactionKind.TRANSFER)
            ),
            is_live(),
        )
    )
    rows = db.execute(
        select(Transaction.occurred_on, Posting.amount, Transaction.note)
        .join(Posting, Posting.transaction_id == Transaction.id)
        .join(Account, Account.id == Posting.account_id)
        .where(
            Transaction.user_id == user.id,
            Transaction.kind == TransactionKind.EXPENSE,
            Transaction.commitment_id.is_(None),
            Account.kind == AccountKind.EXPENSE,
            Account.key.is_(None) | Account.key.not_in(FIXED),
            Posting.amount > 0,
            is_live(),
        )
        .order_by(Transaction.occurred_on, Transaction.created_at)
    )
    return since, [Spent(day, int(amount), note) for day, amount, note in rows]
