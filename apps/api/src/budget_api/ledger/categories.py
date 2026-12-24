"""Categories every new user starts with. Existing users got theirs in the migration."""

from uuid import UUID

from sqlalchemy.orm import Session

from budget_api.ledger.models import Account, AccountKind

DEFAULTS: tuple[tuple[AccountKind, str, str], ...] = (
    (AccountKind.EXPENSE, "groceries", "Groceries"),
    (AccountKind.EXPENSE, "takeout", "Takeout & eating out"),
    (AccountKind.EXPENSE, "tea_snacks", "Tea & snacks"),
    (AccountKind.EXPENSE, "transport", "Transport"),
    (AccountKind.EXPENSE, "fuel", "Fuel"),
    (AccountKind.EXPENSE, "bills", "Bills & recharges"),
    (AccountKind.EXPENSE, "rent", "Rent"),
    (AccountKind.EXPENSE, "emi", "EMIs & loans"),
    (AccountKind.EXPENSE, "shopping", "Shopping"),
    (AccountKind.EXPENSE, "health", "Health"),
    (AccountKind.EXPENSE, "entertainment", "Entertainment"),
    (AccountKind.EXPENSE, "travel", "Travel"),
    (AccountKind.EXPENSE, "education", "Education"),
    (AccountKind.EXPENSE, "gifts", "Gifts & family"),
    (AccountKind.EXPENSE, "other_expense", "Other"),
    (AccountKind.INCOME, "salary", "Salary"),
    (AccountKind.INCOME, "interest", "Interest & cashback"),
    (AccountKind.INCOME, "other_income", "Other income"),
    (AccountKind.EQUITY, "balancing", "Opening balances & corrections"),
)


def add_default_categories(db: Session, user_id: UUID) -> None:
    db.add_all(
        Account(user_id=user_id, kind=kind.value, key=key, name=name, sort=sort)
        for sort, (kind, key, name) in enumerate(DEFAULTS)
    )
