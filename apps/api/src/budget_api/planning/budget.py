"""Pulls the parts together: what is safe to spend, what is due, and what is near its limit."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.ledger.models import MONEY_KINDS, Account, AccountKind, Posting, Transaction
from budget_api.ledger.queries import is_live
from budget_api.ledger.schemas import minor_unit
from budget_api.ledger.service import list_people
from budget_api.planning import commitments, limits
from budget_api.planning.allowance import work_out
from budget_api.planning.models import (
    BudgetSettings,
    Commitment,
    CommitmentKind,
    MoveSource,
    PiggyBank,
    PiggyMove,
)
from budget_api.planning.schedule import add_months
from budget_api.planning.schemas import (
    AllowanceOut,
    BudgetOut,
    CardBillOut,
    DueOut,
    SettingsIn,
)
from budget_api.statements.service import latest_bills

# When salary is late, plan for a careful week instead of guessing when it will arrive.
LATE_WINDOW = timedelta(days=10)
LATE_HORIZON = timedelta(days=7)
LOOK_AHEAD = timedelta(days=31)


@dataclass(frozen=True)
class Cycle:
    """The stretch of days the money at hand has to cover: from `start` up to `until`."""

    start: date
    until: date
    payday: Commitment | None
    late: bool


def find_cycle(today: date, active: list[Commitment], settled: commitments.Settled) -> Cycle:
    incomes = [item for item in active if item.kind == CommitmentKind.INCOME]
    if not incomes:
        start = today.replace(day=1)
        return Cycle(start, add_months(start, 1), None, False)
    # The largest one is the salary. A small side income shouldn't end the month early.
    payday = max(incomes, key=lambda item: item.amount)
    horizon = add_months(max(today, payday.first_due_on), payday.every_months * 2)
    pending = commitments.unsettled(payday, settled, horizon)
    for due in pending:
        if today - LATE_WINDOW <= due <= today:
            return Cycle(add_months(due, -payday.every_months), today + LATE_HORIZON, payday, True)
        if due > today:
            return Cycle(add_months(due, -payday.every_months), due, payday, False)
    start = today.replace(day=1)
    return Cycle(start, add_months(start, 1), None, False)


def get_settings(db: Session, user: User) -> BudgetSettings:
    return db.get(BudgetSettings, user.id) or BudgetSettings(
        user_id=user.id, buffer=0, round_up_to=0
    )


def save_settings(db: Session, user: User, data: SettingsIn) -> None:
    db.merge(BudgetSettings(user_id=user.id, **data.model_dump()))


def _spent_today(db: Session, user: User, today: date) -> int:
    """Today's spending, leaving out bills: those were held back all along."""
    total = db.scalar(
        select(func.sum(Posting.amount))
        .join(Transaction, Transaction.id == Posting.transaction_id)
        .join(Account, Account.id == Posting.account_id)
        .where(
            Transaction.user_id == user.id,
            Transaction.occurred_on == today,
            Transaction.commitment_id.is_(None),
            Account.kind == AccountKind.EXPENSE,
            is_live(),
        )
    )
    return int(total or 0)


def _piggy_totals(db: Session, user: User, cycle: Cycle, today: date) -> tuple[int, int, int]:
    """Saved overall, still planned for this cycle, and swept from today's leftover."""
    moves = select(func.coalesce(func.sum(PiggyMove.amount), 0)).where(PiggyMove.user_id == user.id)
    saved = int(db.scalar(moves) or 0)
    swept = moves.where(PiggyMove.source == MoveSource.LEFTOVER, PiggyMove.day == today)
    planned = 0
    plans = select(PiggyBank).where(PiggyBank.user_id == user.id, PiggyBank.archived.is_(False))
    for piggy in db.scalars(plans.where(PiggyBank.monthly > 0)):
        put_in = db.scalar(
            moves.where(
                PiggyMove.piggy_bank_id == piggy.id,
                PiggyMove.source == MoveSource.MANUAL,
                PiggyMove.day >= cycle.start,
            )
        )
        planned += min(piggy.monthly, max(0, piggy.monthly - int(put_in or 0)))
    return saved, planned, int(db.scalar(swept) or 0)


def get_budget(db: Session, user: User) -> BudgetOut:
    today = today_in(user.timezone)
    active = commitments.active(db, user)
    settled = commitments.settled_months(db, user)
    cycle = find_cycle(today, active, settled)

    dues = sorted(
        (
            DueOut(
                commitment_id=item.id,
                kind=CommitmentKind(item.kind),
                name=item.name,
                amount=item.amount,
                due_on=due,
                account_id=item.account_id,
                category_id=item.category_id,
                overdue=due < today,
                # What falls on payday itself is paid from the new salary.
                reserved=item.kind != CommitmentKind.INCOME and due < cycle.until,
            )
            for item in active
            for due in commitments.unsettled(item, settled, max(cycle.until, today + LOOK_AHEAD))
        ),
        key=lambda due: (due.due_on, due.name),
    )

    balances = db.execute(
        select(Account, func.sum(Posting.amount))
        .join(Posting, Posting.account_id == Account.id)
        .where(Account.user_id == user.id, Account.kind.in_(MONEY_KINDS))
        .group_by(Account.id)
    ).all()
    held = sum(int(balance) for account, balance in balances if account.kind != AccountKind.CARD)
    # A card in credit isn't cash, so it doesn't offset what another card is owed.
    owed = later = 0
    card_bills = []
    bills_by_card = latest_bills(db, user)
    for account, balance in balances:
        if account.kind != AccountKind.CARD:
            continue
        debt = max(0, -int(balance))
        if known := bills_by_card.get(account.id):
            bill, paid = known
            # Installments the bank hasn't asked for yet come out of later salaries.
            later_bills = bill.closing - bill.total_due
            left = max(0, bill.total_due - paid)
            if bill.typed:
                # The bank's figure wins over a balance that is behind.
                debt = max(debt, left + later_bills)
            installments = min(debt, later_bills)
            debt -= installments
            later += installments
            if left:
                card_bills.append(
                    CardBillOut(
                        account_id=account.id,
                        name=account.name,
                        left=left,
                        minimum_left=max(0, bill.minimum_due - paid),
                        due_on=bill.due_on,
                        overdue=bill.due_on < today,
                        statement_on=bill.statement_on,
                        total_due=bill.total_due,
                        minimum_due=bill.minimum_due,
                        later=later_bills,
                        typed=bill.typed,
                    )
                )
        owed += debt

    # What others owe the user isn't counted until it arrives.
    people_dues = sum(max(0, -person.balance) for person in list_people(db, user))
    settings = get_settings(db, user)
    saved, planned, swept = _piggy_totals(db, user, cycle, today)
    bills = sum(due.amount for due in dues if due.reserved)
    spent = _spent_today(db, user, today)
    days = (cycle.until - today).days
    result = work_out(
        held=held,
        card_dues=owed,
        people_dues=people_dues,
        bills=bills,
        piggy_saved=saved,
        piggy_planned=planned,
        buffer=settings.buffer,
        spent_today=spent,
        swept_today=swept,
        days=days,
        unit=minor_unit(user.currency),
    )
    return BudgetOut(
        today=today,
        allowance=AllowanceOut(
            until=cycle.until,
            payday_name=cycle.payday.name if cycle.payday else None,
            payday_late=cycle.late,
            days=days,
            held=held,
            card_dues=owed,
            card_later=later,
            people_dues=people_dues,
            bills=bills,
            piggy_saved=saved,
            piggy_planned=planned,
            buffer=settings.buffer,
            free=result.free,
            daily=result.daily,
            spent_today=spent,
            left_today=result.left_today,
        ),
        dues=dues,
        card_bills=sorted(card_bills, key=lambda bill: bill.due_on),
        limits=limits.list_limits(db, user),
        round_up_to=settings.round_up_to,
    )
