"""The only code that writes money. Everything else goes through these functions."""

from collections.abc import Iterable
from datetime import date, timedelta
from uuid import UUID, uuid4, uuid5
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, tuple_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.auth.schemas import Currency
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError
from budget_api.ledger.models import (
    MONEY_KINDS,
    PAYER_KINDS,
    Account,
    AccountKind,
    AlreadyCounted,
    Posting,
    Transaction,
    TransactionKind,
)
from budget_api.ledger.queries import is_live
from budget_api.ledger.schemas import (
    AccountIn,
    AccountOut,
    AccountUpdate,
    BalanceIn,
    CategoryTotal,
    MoneyKind,
    MonthSummary,
    PersonIn,
    PersonOut,
    PersonUpdate,
    Share,
    TransactionIn,
    TransactionOut,
    TransactionPage,
)
from budget_api.planning.commitments import check_settlement
from budget_api.statements.models import CardBill

Lines = list[tuple[UUID, int]]

CATEGORY_KINDS = (AccountKind.EXPENSE, AccountKind.INCOME)

NOT_FOUND = AppError(404, "not_found", "That no longer exists.")
NOT_EDITABLE = AppError(409, "not_editable", "That entry can't be changed.")
HAS_STATEMENTS = AppError(
    409, "has_statements", "This card has bills, so it has to stay a credit card."
)
ID_REUSED = AppError(409, "id_reused", "This entry was already saved with different details.")


def today_for(user: User) -> date:
    return today_in(user.timezone)


# --- Posting -----------------------------------------------------------------------------


def _matches(tx: Transaction, wanted: Transaction, lines: Lines) -> bool:
    return (
        tx.kind == wanted.kind
        and tx.occurred_on == wanted.occurred_on
        and tx.note == wanted.note
        and tx.reverses_id == wanted.reverses_id
        and tx.commitment_id == wanted.commitment_id
        and tx.due_on == wanted.due_on
        and sorted((p.account_id, p.amount) for p in tx.postings) == sorted(lines)
    )


def _find(db: Session, user: User, transaction_id: UUID) -> Transaction | None:
    return db.scalar(
        select(Transaction).where(Transaction.user_id == user.id, Transaction.id == transaction_id)
    )


def _post(
    db: Session,
    user: User,
    *,
    id: UUID,
    kind: TransactionKind,
    occurred_on: date,
    lines: Lines,
    note: str = "",
    reverses_id: UUID | None = None,
    commitment_id: UUID | None = None,
    due_on: date | None = None,
) -> Transaction:
    """Record a transaction once. Sending the same one again returns the first."""
    tx = Transaction(
        id=id,
        user_id=user.id,
        kind=kind.value,
        occurred_on=occurred_on,
        note=note,
        currency=user.currency,
        reverses_id=reverses_id,
        commitment_id=commitment_id,
        due_on=due_on,
    )
    if existing := _find(db, user, id):
        if _matches(existing, tx, lines):
            return existing
        raise ID_REUSED
    try:
        with db.begin_nested():
            db.add(tx)
            db.flush()
            db.add_all(
                Posting(user_id=user.id, transaction_id=id, account_id=account_id, amount=amount)
                for account_id, amount in lines
            )
    except IntegrityError as exc:
        # Another request got there first.
        if (existing := _find(db, user, id)) and _matches(existing, tx, lines):
            return existing
        raise ID_REUSED from exc
    db.refresh(tx)
    return tx


def _lines(db: Session, user: User, data: TransactionIn) -> Lines:
    """Turn what the user entered into balanced postings, checking they own both sides."""
    other_id = data.to_account_id if data.kind == "transfer" else data.category_id
    assert other_id is not None  # noqa: S101  (guaranteed by TransactionIn)
    people = [share.person_id for share in data.shares]
    kinds = {
        account.id: account.kind
        for account in db.scalars(
            select(Account).where(
                Account.user_id == user.id, Account.id.in_([data.account_id, other_id, *people])
            )
        )
    }
    allowed = {
        "expense": (AccountKind.EXPENSE,),
        # Being paid back for something lowers what was spent on it. It isn't income.
        "income": (AccountKind.INCOME, AccountKind.EXPENSE),
        "transfer": PAYER_KINDS,
    }[data.kind]
    payers = MONEY_KINDS if data.kind == "income" or people else PAYER_KINDS
    if (
        kinds.get(data.account_id) not in payers
        or kinds.get(other_id) not in allowed
        or any(kinds.get(person) != AccountKind.PERSON for person in people)
    ):
        raise AppError(422, "unknown_account", "That account or category doesn't exist.")
    into_account = data.amount if data.kind == "income" else -data.amount
    shared = sum(share.amount for share in data.shares)
    lines = [(data.account_id, into_account), (other_id, -into_account - shared)]
    # Paying only for others is no spending of one's own.
    return [line for line in lines if line[1]] + [
        (share.person_id, share.amount) for share in data.shares
    ]


def _check_date(user: User, occurred_on: date) -> None:
    # A day's slack, because a phone may be in another timezone.
    if not date(2000, 1, 1) <= occurred_on <= today_for(user) + timedelta(days=1):
        raise AppError(422, "bad_date", "The date can't be in the future.")


def record(db: Session, user: User, data: TransactionIn) -> TransactionOut:
    _check_date(user, data.occurred_on)
    # A retry is already settled by its own first attempt, so only new entries are checked.
    if data.commitment_id and data.due_on and _find(db, user, data.id) is None:
        check_settlement(db, user, data.commitment_id, data.due_on, data.kind)
    tx = _post(
        db,
        user,
        id=data.id,
        kind=TransactionKind(data.kind),
        occurred_on=data.occurred_on,
        note=data.note,
        lines=_lines(db, user, data),
        commitment_id=data.commitment_id,
        due_on=data.due_on,
    )
    return present(db, user, [tx])[0]


def import_entries(db: Session, user: User, entries: list[TransactionIn]) -> int:
    """Record entries from a statement, skipping any recorded before. Returns how many were new.

    An account's balance was right on the day it was entered or last corrected, so it already
    includes everything before then. Those entries still count as spending, but one visible
    correction keeps them from changing the balance a second time.
    """
    people = {person.id for person in list_people(db, user)}
    touched = {i for entry in entries for i in (entry.account_id, entry.to_account_id) if i}
    touched -= people
    # Always locked in the same order, so two imports can't block each other.
    known_on = {i: _balance_known_on(db, user, i) for i in sorted(touched)}
    counted: dict[UUID, list[tuple[TransactionIn, int]]] = {}
    added = 0
    for entry in entries:
        if _find(db, user, entry.id) is not None:
            continue
        record(db, user, entry)
        added += 1
        for account_id, amount in _lines(db, user, entry):
            if account_id in known_on and entry.occurred_on <= known_on[account_id]:
                counted.setdefault(account_id, []).append((entry, amount))
    for account_id, effects in counted.items():
        correction = _correct_for_import(
            db,
            user,
            id=uuid5(account_id, "|".join(sorted(str(entry.id) for entry, _ in effects))),
            account_id=account_id,
            amount=-sum(amount for _, amount in effects),
            occurred_on=min(entry.occurred_on for entry, _ in effects),
        )
        db.add_all(
            AlreadyCounted(
                user_id=user.id,
                transaction_id=entry.id,
                account_id=account_id,
                correction_id=correction,
            )
            for entry, _ in effects
        )
    db.flush()
    return added


def _correct_for_import(
    db: Session, user: User, *, id: UUID, account_id: UUID, amount: int, occurred_on: date
) -> UUID | None:
    if not amount:
        return None
    return _post(
        db,
        user,
        id=id,
        kind=TransactionKind.ADJUSTMENT,
        occurred_on=occurred_on,
        note="Imported, already in your balance",
        lines=[(account_id, amount), (_balancing_account(db, user), -amount)],
    ).id


def _keep_balances(db: Session, user: User, old: Transaction, new: Transaction | None) -> None:
    """After `old` is deleted or becomes `new`, keep balances that never depended on it."""
    of_old = select(AlreadyCounted.account_id).where(AlreadyCounted.transaction_id == old.id)
    # Locked in the same order as an import does, then read again in case one just changed.
    for account_id in sorted(db.scalars(of_old).all()):
        _money_account(db, user, account_id)
        mark = db.scalars(
            select(AlreadyCounted)
            .where(AlreadyCounted.transaction_id == old.id, AlreadyCounted.account_id == account_id)
            .execution_options(populate_existing=True)
        ).one()
        before, after = (
            sum(p.amount for p in tx.postings if p.account_id == account_id) if tx else 0
            for tx in (old, new)
        )
        covered = mark.correction_id
        if new and after:
            db.add(
                AlreadyCounted(
                    user_id=user.id,
                    transaction_id=new.id,
                    account_id=account_id,
                    correction_id=covered,
                )
            )
            db.flush()
        if before == after:
            continue
        amount, occurred_on = before - after, old.occurred_on
        if covered:
            correction, reversed_by = _lock(db, user, covered)
            if reversed_by is None:
                amount += sum(p.amount for p in correction.postings if p.account_id == account_id)
                occurred_on = correction.occurred_on
                _cancel(db, user, correction, uuid4())
        now = _correct_for_import(
            db, user, id=uuid4(), account_id=account_id, amount=amount, occurred_on=occurred_on
        )
        # The others it covered move along. Without one, this entry's own mark is enough.
        same = AlreadyCounted.correction_id == covered
        only = AlreadyCounted.transaction_id.in_([old.id, *([new.id] if new else [])])
        db.execute(
            update(AlreadyCounted)
            .where(AlreadyCounted.account_id == account_id, same if covered else only)
            .values(correction_id=now)
        )


def match_balance(db: Session, user: User, account_id: UUID, balance: int, on: date) -> None:
    """Correct an account to its statement, unless the user stated its balance after that."""
    if _balance_known_on(db, user, account_id) > on:
        return
    then = db.scalar(
        select(func.sum(Posting.amount))
        .join(Transaction, Transaction.id == Posting.transaction_id)
        .where(Posting.account_id == account_id, Transaction.occurred_on <= on)
    )
    if difference := balance - int(then or 0):
        _post(
            db,
            user,
            id=uuid4(),
            kind=TransactionKind.ADJUSTMENT,
            occurred_on=on,
            note="Matched to your statement",
            lines=[(account_id, difference), (_balancing_account(db, user), -difference)],
        )


def _balance_known_on(db: Session, user: User, account_id: UUID) -> date:
    """The last day the user stated this account's balance: on adding or correcting it."""
    account = _money_account(db, user, account_id)
    corrected = db.scalar(
        select(func.max(Transaction.occurred_on))
        .join(Posting, Posting.transaction_id == Transaction.id)
        .where(
            Posting.account_id == account_id,
            Transaction.kind == TransactionKind.ADJUSTMENT,
            is_live(),
        )
    )
    added = account.created_at.astimezone(ZoneInfo(user.timezone)).date()
    return max(added, corrected or added)


def _lock(db: Session, user: User, transaction_id: UUID) -> tuple[Transaction, UUID | None]:
    """An entry and the id of its reversal. Changes to the same entry wait their turn."""
    tx = db.scalar(
        select(Transaction)
        .where(Transaction.user_id == user.id, Transaction.id == transaction_id)
        .with_for_update()
    )
    if tx is None:
        raise NOT_FOUND
    return tx, db.scalar(select(Transaction.id).where(Transaction.reverses_id == tx.id))


def _cancel(db: Session, user: User, tx: Transaction, reversal_id: UUID) -> None:
    _post(
        db,
        user,
        id=reversal_id,
        kind=TransactionKind.REVERSAL,
        occurred_on=tx.occurred_on,
        lines=[(p.account_id, -p.amount) for p in tx.postings],
        reverses_id=tx.id,
    )


def reverse(db: Session, user: User, transaction_id: UUID, reversal_id: UUID) -> None:
    """Cancel an entry by posting its opposite. Cancelling it again changes nothing."""
    tx, reversed_by = _lock(db, user, transaction_id)
    if tx.kind == TransactionKind.REVERSAL:
        raise NOT_EDITABLE
    if reversed_by is None:
        _cancel(db, user, tx, reversal_id)
        _keep_balances(db, user, tx, None)


def replace(db: Session, user: User, transaction_id: UUID, data: TransactionIn) -> TransactionOut:
    """Correct an entry: cancel it and record the new version, together or not at all."""
    tx, reversed_by = _lock(db, user, transaction_id)
    if tx.kind not in ("expense", "income", "transfer") or data.id == transaction_id:
        raise NOT_EDITABLE
    reversal_id = _derived_id(data.id)
    if reversed_by is None:
        _cancel(db, user, tx, reversal_id)
    elif reversed_by != reversal_id:
        raise AppError(409, "already_changed", "This entry was already changed or deleted.")
    result = record(db, user, data)
    if reversed_by is None:
        _keep_balances(db, user, tx, _find(db, user, data.id))
    return result


def _derived_id(source: UUID) -> UUID:
    """The id for a second entry made by the same request, so a retry finds it again."""
    return uuid5(source, "budget-planner")


# --- Accounts ----------------------------------------------------------------------------


def _balancing_account(db: Session, user: User) -> UUID:
    return db.scalars(
        select(Account.id).where(Account.user_id == user.id, Account.key == "balancing")
    ).one()


def _balance(db: Session, account_id: UUID) -> int:
    total = db.scalar(select(func.sum(Posting.amount)).where(Posting.account_id == account_id))
    return int(total or 0)


def _money_account(db: Session, user: User, account_id: UUID) -> Account:
    account = db.scalar(
        select(Account)
        .where(Account.user_id == user.id, Account.id == account_id, Account.kind.in_(MONEY_KINDS))
        # Waits for entries being saved to this account, and holds back new ones.
        .with_for_update()
    )
    if account is None:
        raise NOT_FOUND
    return account


def _account_out(account: Account, balance: int) -> AccountOut:
    return AccountOut(
        id=account.id,
        kind=MoneyKind(account.kind),
        name=account.name,
        archived=account.archived,
        balance=balance,
    )


def _with_balances(
    db: Session, user: User, kinds: tuple[AccountKind, ...]
) -> list[tuple[Account, int]]:
    rows = db.execute(
        select(Account, func.coalesce(func.sum(Posting.amount), 0))
        .outerjoin(Posting, Posting.account_id == Account.id)
        .where(Account.user_id == user.id, Account.kind.in_(kinds))
        .group_by(Account.id)
        .order_by(Account.created_at, Account.id)
    )
    return [(account, int(balance)) for account, balance in rows]


def list_accounts(db: Session, user: User) -> list[AccountOut]:
    return [
        _account_out(account, balance) for account, balance in _with_balances(db, user, MONEY_KINDS)
    ]


def create_account(db: Session, user: User, data: AccountIn) -> AccountOut:
    return _account_out(*_open(db, user, data.id, AccountKind(data.kind), data.name, data.balance))


def _open(
    db: Session, user: User, account_id: UUID, kind: AccountKind, name: str, balance: int
) -> tuple[Account, int]:
    """Create an account with what is in it. Sending the same one again changes nothing."""
    # Locks the user, so the currency can't change while their first account is added.
    db.refresh(user, with_for_update=True)
    existing = db.get(Account, account_id)
    if existing is not None:
        if existing.user_id != user.id or (existing.kind, existing.name) != (kind, name):
            raise ID_REUSED
        return existing, _balance(db, existing.id)
    account = Account(id=account_id, user_id=user.id, kind=kind.value, name=name)
    try:
        with db.begin_nested():
            db.add(account)
    except IntegrityError as exc:
        raise ID_REUSED from exc
    if balance:
        _post(
            db,
            user,
            id=_derived_id(account_id),
            kind=TransactionKind.OPENING,
            occurred_on=today_for(user),
            lines=[(account.id, balance), (_balancing_account(db, user), -balance)],
        )
    return account, balance


def list_people(db: Session, user: User) -> list[PersonOut]:
    people = _with_balances(db, user, (AccountKind.PERSON,))
    return [_person_out(person, balance) for person, balance in people]


def _person_out(person: Account, balance: int) -> PersonOut:
    return PersonOut(id=person.id, name=person.name, archived=person.archived, balance=balance)


def create_person(db: Session, user: User, data: PersonIn) -> PersonOut:
    return _person_out(*_open(db, user, data.id, AccountKind.PERSON, data.name, data.balance))


def update_person(db: Session, user: User, person_id: UUID, data: PersonUpdate) -> PersonOut:
    person = db.scalar(
        select(Account)
        .where(
            Account.user_id == user.id,
            Account.id == person_id,
            Account.kind == AccountKind.PERSON,
        )
        .with_for_update()
    )
    if person is None:
        raise NOT_FOUND
    balance = _balance(db, person.id)
    if data.archived and balance:
        raise AppError(409, "not_settled", f"Settle up with {person.name} first.")
    for field, value in data.model_dump(exclude_none=True).items():
        setattr(person, field, value)
    return _person_out(person, balance)


def update_account(db: Session, user: User, account_id: UUID, data: AccountUpdate) -> AccountOut:
    account = _money_account(db, user, account_id)
    has_bill = select(CardBill.id).where(CardBill.account_id == account.id).limit(1)
    if data.kind and data.kind != account.kind and db.scalar(has_bill):
        # Its bills and EMIs would be left without a card.
        raise HAS_STATEMENTS
    for field, value in data.model_dump(exclude_none=True).items():
        setattr(account, field, value)
    return _account_out(account, _balance(db, account.id))


def correct_balance(db: Session, user: User, account_id: UUID, data: BalanceIn) -> AccountOut:
    """Match the bank's figure by posting the difference as a visible correction."""
    account = _money_account(db, user, account_id)
    if _find(db, user, data.id) is None:
        difference = data.balance - _balance(db, account.id)
        if difference:
            _post(
                db,
                user,
                id=data.id,
                kind=TransactionKind.ADJUSTMENT,
                occurred_on=today_for(user),
                lines=[(account.id, difference), (_balancing_account(db, user), -difference)],
            )
    return _account_out(account, _balance(db, account.id))


def list_categories(db: Session, user: User) -> Iterable[Account]:
    return db.scalars(
        select(Account)
        .where(
            Account.user_id == user.id,
            Account.kind.in_([AccountKind.EXPENSE, AccountKind.INCOME]),
            Account.archived.is_(False),
        )
        .order_by(Account.sort, Account.name)
    )


def has_money_accounts(db: Session, user: User) -> bool:
    found = select(Account.id).where(Account.user_id == user.id, Account.kind.in_(PAYER_KINDS))
    return db.scalar(found.limit(1)) is not None


# --- Reading -----------------------------------------------------------------------------


def list_spending(db: Session, user: User, category_key: str) -> list[TransactionOut]:
    """Everything spent on one category, newest first. Being paid back isn't spending."""
    spent = (
        select(Posting.transaction_id)
        .join(Account, Account.id == Posting.account_id)
        .where(Account.user_id == user.id, Account.key == category_key, Posting.amount > 0)
    )
    found = db.scalars(
        select(Transaction)
        .where(Transaction.user_id == user.id, Transaction.id.in_(spent), is_live())
        .order_by(Transaction.occurred_on.desc(), Transaction.id)
    )
    return present(db, user, list(found))


def present(db: Session, user: User, transactions: list[Transaction]) -> list[TransactionOut]:
    """Turn postings back into "paid from this, for that"."""
    ids = {p.account_id for tx in transactions for p in tx.postings}
    kinds = {
        account_id: kind
        for account_id, kind in db.execute(
            select(Account.id, Account.kind).where(Account.user_id == user.id, Account.id.in_(ids))
        )
    }
    result = []
    for tx in transactions:
        is_transfer = tx.kind == TransactionKind.TRANSFER
        is_expense = tx.kind == TransactionKind.EXPENSE
        if is_transfer or is_expense:
            account = tx.postings[0]  # ordered by amount: money leaves the first
        else:
            account = next(p for p in tx.postings if kinds[p.account_id] in PAYER_KINDS)
        others = [p for p in tx.postings if p is not account]
        category = next((p for p in others if kinds[p.account_id] in CATEGORY_KINDS), None)
        shares = [p for p in others if is_expense and kinds[p.account_id] == AccountKind.PERSON]
        result.append(
            TransactionOut(
                id=tx.id,
                kind=TransactionKind(tx.kind),
                amount=-account.amount if is_transfer or is_expense else account.amount,
                currency=Currency(tx.currency),
                occurred_on=tx.occurred_on,
                note=tx.note,
                account_id=account.account_id,
                category_id=category.account_id if category else None,
                to_account_id=others[0].account_id if is_transfer else None,
                shares=[Share(person_id=p.account_id, amount=p.amount) for p in shares],
                commitment_id=tx.commitment_id,
                due_on=tx.due_on,
            )
        )
    return result


def list_transactions(
    db: Session, user: User, *, cursor: UUID | None, limit: int, person_id: UUID | None = None
) -> TransactionPage:
    """Newest first, leaving out cancelled entries and the reversals that cancelled them."""
    order = (Transaction.occurred_on, Transaction.created_at, Transaction.id)
    query = select(Transaction).where(Transaction.user_id == user.id, is_live())
    if person_id is not None:
        with_them = select(Posting.transaction_id).where(Posting.account_id == person_id)
        query = query.where(Transaction.id.in_(with_them))
    if cursor is not None:
        after = _find(db, user, cursor)
        if after is None:
            raise NOT_FOUND
        query = query.where(tuple_(*order) < (after.occurred_on, after.created_at, after.id))
    rows = list(db.scalars(query.order_by(*(column.desc() for column in order)).limit(limit + 1)))
    page = rows[:limit]
    return TransactionPage(
        items=present(db, user, page),
        next_cursor=page[-1].id if len(rows) > limit else None,
    )


def month_summary(db: Session, user: User, month: date) -> MonthSummary:
    next_month = (month.replace(day=1) + timedelta(days=32)).replace(day=1)
    total = func.sum(Posting.amount)
    rows = db.execute(
        select(Account.id, Account.kind, total)
        .join(Posting, Posting.account_id == Account.id)
        .join(Transaction, Transaction.id == Posting.transaction_id)
        .where(
            Account.user_id == user.id,
            Account.kind.in_([AccountKind.EXPENSE, AccountKind.INCOME]),
            Transaction.occurred_on >= month.replace(day=1),
            Transaction.occurred_on < next_month,
        )
        .group_by(Account.id)
        .having(total != 0)
        .order_by(total.desc())
    ).all()
    return MonthSummary(
        month=month.strftime("%Y-%m"),
        income=-sum(int(amount) for _, kind, amount in rows if kind == AccountKind.INCOME),
        spent=sum(int(amount) for _, kind, amount in rows if kind == AccountKind.EXPENSE),
        by_category=[
            CategoryTotal(category_id=account_id, amount=int(amount))
            for account_id, kind, amount in rows
            if kind == AccountKind.EXPENSE
        ],
    )
