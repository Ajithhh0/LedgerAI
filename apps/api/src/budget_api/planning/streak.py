"""Days without eating out or ordering in."""

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError
from budget_api.ledger.models import Account, Posting, Transaction
from budget_api.ledger.queries import is_live
from budget_api.planning.models import CheckIn
from budget_api.planning.schemas import StreakDay, StreakOut

# How far back a missed check-in can still be filled in.
GRACE_DAYS = 7
ONE_DAY = timedelta(days=1)


def count_streaks(clean: set[date], today: date) -> tuple[int, int]:
    """Current and best run of clean days. Today only ever adds; it isn't over yet."""
    best = 0
    for day in clean:
        if day - ONE_DAY not in clean:  # the start of a run
            length = 1
            while day + ONE_DAY * length in clean:
                length += 1
            best = max(best, length)
    day = today if today in clean else today - ONE_DAY
    current = 0
    while day in clean:
        current += 1
        day -= ONE_DAY
    return current, best


def check_in(db: Session, user: User, day: date, ate_out: bool) -> None:
    today = today_in(user.timezone)
    if not today - ONE_DAY * GRACE_DAYS <= day <= today:
        raise AppError(422, "bad_day", f"Only the last {GRACE_DAYS} days can be filled in.")
    statement = insert(CheckIn).values(user_id=user.id, day=day, ate_out=ate_out)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[CheckIn.user_id, CheckIn.day], set_={"ate_out": ate_out}
        )
    )


def get_streak(db: Session, user: User) -> StreakOut:
    today = today_in(user.timezone)
    answers = {
        day: ate_out
        for day, ate_out in db.execute(
            select(CheckIn.day, CheckIn.ate_out).where(CheckIn.user_id == user.id)
        )
    }
    # What was actually bought wins over what was answered.
    bought = set(
        db.scalars(
            select(Transaction.occurred_on)
            .join(Posting, Posting.transaction_id == Transaction.id)
            .join(Account, Account.id == Posting.account_id)
            .where(
                Transaction.user_id == user.id,
                Account.key == "takeout",
                Posting.amount > 0,
                is_live(),
            )
        )
    )
    clean = {day for day, ate_out in answers.items() if not ate_out} - bought
    current, best = count_streaks(clean, today)

    def state(day: date) -> StreakDay:
        if day in bought or answers.get(day):
            return StreakDay(day=day, state="ate_out")
        return StreakDay(day=day, state="clean" if day in clean else "unknown")

    return StreakOut(
        current=current,
        best=best,
        days=[state(today - ONE_DAY * back) for back in reversed(range(14))],
    )
