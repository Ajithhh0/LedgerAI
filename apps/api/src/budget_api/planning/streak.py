"""Days without eating out or ordering in, worked out from the entries alone."""

from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.ledger.models import Transaction
from budget_api.ledger.queries import is_live
from budget_api.ledger.schemas import TransactionOut
from budget_api.ledger.service import list_spending
from budget_api.planning.schemas import StreakDay, StreakOut

SHOWN = 14
ONE_DAY = timedelta(days=1)


def count_streaks(since: date, bought: set[date], today: date) -> tuple[int, int]:
    """Current and best run of finished days without takeout. Buying some today ends the run."""
    best = run = 0
    day = since
    while day < today:
        run = 0 if day in bought else run + 1
        best = max(best, run)
        day += ONE_DAY
    return (0 if today in bought else run), best


def get_streak(db: Session, user: User) -> StreakOut:
    today = today_in(user.timezone)
    # Nothing is known about the days before the first entry, so they don't count.
    since = db.scalar(
        select(func.min(Transaction.occurred_on)).where(Transaction.user_id == user.id, is_live())
    )
    bought: dict[date, list[TransactionOut]] = defaultdict(list)
    for entry in list_spending(db, user, "takeout"):
        if entry.occurred_on <= today:
            bought[entry.occurred_on].append(entry)
    current, best = count_streaks(since or today, set(bought), today)

    def show(day: date) -> StreakDay:
        if day in bought:
            return StreakDay(day=day, state="takeout", entries=bought[day])
        if since is None or day < since:
            return StreakDay(day=day, state="no_data", entries=[])
        return StreakDay(day=day, state="clean" if day < today else "so_far", entries=[])

    return StreakOut(
        current=current,
        best=best,
        last_takeout_on=max(bought, default=None),
        days=[show(today - ONE_DAY * back) for back in reversed(range(SHOWN))],
    )
