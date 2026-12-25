"""Reviewing a statement, then adding its lines to the ledger exactly once."""

from collections import Counter
from datetime import timedelta
from uuid import UUID, uuid5

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.errors import AppError
from budget_api.ledger import service as ledger
from budget_api.ledger.models import Account, AccountKind, Posting, Transaction, TransactionKind
from budget_api.ledger.queries import is_live
from budget_api.ledger.schemas import AccountIn, MoneyKind, TransactionIn
from budget_api.statements.categorise import guess
from budget_api.statements.models import CardBill
from budget_api.statements.parsers.base import CardStatement, Line, LineKind
from budget_api.statements.reader import read_statement
from budget_api.statements.schemas import (
    ImportIn,
    ImportOut,
    LineIn,
    LineOut,
    PreviewIn,
    PreviewOut,
    StatementFile,
)

# A shop's own date and the bank's can differ by a few days.
NEARBY = timedelta(days=3)
MONEY_IN = (LineKind.CREDIT, LineKind.PAYMENT)


def _read(user: User, data: StatementFile) -> CardStatement:
    if user.currency != "INR":
        raise AppError(422, "wrong_currency", "This statement is in rupees, but your app isn't.")
    return read_statement(data.file, data.password.get_secret_value())


def entry_ids(account_id: UUID, lines: list[Line]) -> list[UUID]:
    """Ids worked out from the lines themselves, so importing one again finds the first.

    Two identical lines on a day are two purchases, told apart by their order.
    """
    seen: Counter[Line] = Counter()
    ids = []
    for line in lines:
        seen[line] += 1
        parts = (line.occurred_on, line.kind, line.amount, seen[line], line.description)
        ids.append(uuid5(account_id, "|".join(map(str, parts))))
    return ids


def _card(db: Session, user: User, account_id: UUID) -> Account:
    account = db.scalar(
        select(Account).where(
            Account.user_id == user.id, Account.id == account_id, Account.kind == AccountKind.CARD
        )
    )
    if account is None:
        raise AppError(404, "not_found", "That card no longer exists.")
    return account


def preview(db: Session, user: User, data: PreviewIn) -> PreviewOut:
    statement = _read(user, data)
    account_id = data.account_id or db.scalar(
        select(CardBill.account_id)
        .where(
            CardBill.user_id == user.id,
            CardBill.issuer == statement.issuer,
            CardBill.digits == statement.digits,
        )
        .order_by(CardBill.statement_on.desc())
        .limit(1)
    )
    imported: set[int] = set()
    entered: set[int] = set()
    if account_id:
        _card(db, user, account_id)
        imported, entered = _already_there(db, user, account_id, statement.lines)

    keys = {account.key: account.id for account in ledger.list_categories(db, user)}
    learned = _learned(db, user, {line.description for line in statement.lines})

    def suggest(line: Line) -> UUID | None:
        side = "income" if line.kind in MONEY_IN else "expense"
        known = learned.get((side, line.description))
        return known or keys.get(guess(line.description, line.kind) or "")

    return PreviewOut(
        issuer=statement.issuer,
        digits=statement.digits,
        statement_on=statement.statement_on,
        due_on=statement.due_on,
        total_due=statement.total_due,
        closing=statement.closing,
        account_id=account_id,
        lines=[
            LineOut(
                index=index,
                occurred_on=line.occurred_on,
                description=line.description,
                amount=line.amount,
                kind=line.kind,
                category_id=None if line.kind == LineKind.PAYMENT else suggest(line),
                status="imported"
                if index in imported
                else "entered"
                if index in entered
                else "new",
            )
            for index, line in enumerate(statement.lines)
        ],
    )


def _learned(db: Session, user: User, names: set[str]) -> dict[tuple[str, str], UUID]:
    """What the user last filed each of these names under."""
    rows = db.execute(
        select(Transaction.kind, Transaction.note, Account.id)
        .join(Posting, Posting.transaction_id == Transaction.id)
        .join(Account, Account.id == Posting.account_id)
        .where(
            Transaction.user_id == user.id,
            Transaction.note.in_(names),
            Account.kind == Transaction.kind,  # the category's side: expense or income
            Account.archived.is_(False),
            is_live(),
        )
        .order_by(Transaction.created_at)
    )
    return {(kind, note): category_id for kind, note, category_id in rows}


def _already_there(
    db: Session, user: User, account_id: UUID, lines: list[Line]
) -> tuple[set[int], set[int]]:
    """Lines imported before (even if since edited or deleted), and lines typed in by hand."""
    ids = entry_ids(account_id, lines)
    known = set(
        db.scalars(
            select(Transaction.id).where(Transaction.user_id == user.id, Transaction.id.in_(ids))
        )
    )
    imported = {index for index, entry_id in enumerate(ids) if entry_id in known}
    if not lines:
        return imported, set()
    days = [line.occurred_on for line in lines]
    candidates = [
        (day, int(amount))
        for day, amount in db.execute(
            select(Transaction.occurred_on, Posting.amount)
            .join(Posting, Posting.transaction_id == Transaction.id)
            .where(
                Transaction.user_id == user.id,
                Posting.account_id == account_id,
                Transaction.kind.in_(
                    [TransactionKind.EXPENSE, TransactionKind.INCOME, TransactionKind.TRANSFER]
                ),
                Transaction.occurred_on.between(min(days) - NEARBY, max(days) + NEARBY),
                Transaction.id.not_in(ids),
                is_live(),
            )
        )
    ]
    entered = set()
    for index, line in enumerate(lines):
        if index in imported:
            continue
        effect = line.amount if line.kind in MONEY_IN else -line.amount
        near = [
            entry
            for entry in candidates
            if entry[1] == effect and abs(entry[0] - line.occurred_on) <= NEARBY
        ]
        if near:
            # Each entry can only account for one line.
            candidates.remove(min(near, key=lambda entry: abs(entry[0] - line.occurred_on)))
            entered.add(index)
    return imported, entered


def import_statement(db: Session, user: User, data: ImportIn) -> ImportOut:
    # Read again rather than trusting figures sent back by the browser.
    statement = _read(user, data)
    if data.new_account_name:
        card = AccountIn(
            id=data.account_id,
            kind=MoneyKind.CARD,
            name=data.new_account_name,
            balance=-statement.closing,
        )
        ledger.create_account(db, user, card)
    account = _card(db, user, data.account_id)
    ids = entry_ids(account.id, statement.lines)
    if any(choice.index >= len(ids) for choice in data.lines):
        raise AppError(422, "bad_line", "That line isn't in this statement.")
    entries = [
        _entry(ids[choice.index], account.id, statement.lines[choice.index], choice)
        for choice in data.lines
    ]
    added = ledger.import_entries(db, user, entries)
    bill = {
        "issuer": statement.issuer,
        "digits": statement.digits,
        "due_on": statement.due_on,
        "total_due": statement.total_due,
        "minimum_due": statement.minimum_due,
        "closing": statement.closing,
    }
    db.execute(
        insert(CardBill)
        .values(user_id=user.id, account_id=account.id, statement_on=statement.statement_on, **bill)
        .on_conflict_do_update(
            index_elements=[CardBill.account_id, CardBill.statement_on], set_=bill
        )
    )
    return ImportOut(added=added)


def _entry(entry_id: UUID, card_id: UUID, line: Line, choice: LineIn) -> TransactionIn:
    is_payment = line.kind == LineKind.PAYMENT
    if (choice.from_account_id if is_payment else choice.category_id) is None:
        raise AppError(422, "incomplete", f"Choose where {line.description} belongs.")
    if choice.from_account_id == card_id:
        raise AppError(422, "same_account", "A card can't pay its own bill.")
    common = {
        "id": entry_id,
        "amount": line.amount,
        "occurred_on": line.occurred_on,
        "note": line.description,
    }
    if is_payment:
        return TransactionIn.model_validate(
            common
            | {
                "kind": "transfer",
                "account_id": choice.from_account_id,
                "to_account_id": card_id,
            }
        )
    kind = "income" if line.kind == LineKind.CREDIT else "expense"
    return TransactionIn.model_validate(
        common | {"kind": kind, "account_id": card_id, "category_id": choice.category_id}
    )


def latest_bills(db: Session, user: User) -> dict[UUID, tuple[CardBill, int]]:
    """Each card's newest bill, and how much has been paid towards it since."""
    newest = (
        select(CardBill)
        .where(CardBill.user_id == user.id)
        .ext(distinct_on(CardBill.account_id))
        .order_by(CardBill.account_id, CardBill.statement_on.desc())
    )
    result = {}
    for bill in db.scalars(newest):
        paid = db.scalar(
            select(func.sum(Posting.amount))
            .join(Transaction, Transaction.id == Posting.transaction_id)
            .where(
                Posting.account_id == bill.account_id,
                Transaction.kind == TransactionKind.TRANSFER,
                Transaction.occurred_on > bill.statement_on,
                Posting.amount > 0,
                is_live(),
            )
        )
        result[bill.account_id] = (bill, int(paid or 0))
    return result
