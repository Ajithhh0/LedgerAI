"""Reviewing a statement, then adding its lines to the ledger exactly once."""

from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import median
from typing import Literal
from uuid import UUID, uuid5

from sqlalchemy import delete, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError
from budget_api.ledger import service as ledger
from budget_api.ledger.models import (
    PAYER_KINDS,
    Account,
    Posting,
    Transaction,
    TransactionKind,
)
from budget_api.ledger.queries import is_live
from budget_api.ledger.schemas import AccountIn, MoneyKind, TransactionIn
from budget_api.planning import commitments
from budget_api.planning.models import Commitment, CommitmentKind
from budget_api.planning.schedule import add_months
from budget_api.statements.categorise import guess
from budget_api.statements.models import CardBill, CardLoan
from budget_api.statements.parsers.base import CardStatement, Line, LineKind, Statement
from budget_api.statements.reader import read_statement
from budget_api.statements.schemas import (
    BillOut,
    CardBillIn,
    CardLoanOut,
    CardLoanUpdate,
    EnteredOut,
    ImportIn,
    ImportOut,
    LineIn,
    LineOut,
    PreviewIn,
    PreviewOut,
    SettlesOut,
    StatementFile,
)

# A shop's own date and the bank's can differ by a few days, and bills are paid early or late.
NEARBY = timedelta(days=3)
DUE_NEARBY = timedelta(days=10)
SAME_BILL = timedelta(days=20)
ENTERED_KINDS = (TransactionKind.EXPENSE, TransactionKind.INCOME, TransactionKind.TRANSFER)


def _read(user: User, data: StatementFile) -> Statement:
    if user.currency != "INR":
        raise AppError(422, "wrong_currency", "This statement is in rupees, but your app isn't.")
    return read_statement(data.file, data.password.get_secret_value())


def _kind(statement: Statement) -> MoneyKind:
    return MoneyKind.CARD if isinstance(statement, CardStatement) else MoneyKind.BANK


def _balance(statement: Statement) -> int:
    """The account's balance on the statement, negative when owed."""
    return -statement.closing if isinstance(statement, CardStatement) else statement.closing


def _key(statement: Statement) -> str:
    return f"{statement.issuer} {statement.digits}"


def entry_ids(account_id: UUID, lines: list[Line]) -> list[UUID]:
    """Ids worked out from the lines themselves, so importing one again finds the first.

    Two identical lines on a day are two purchases, told apart by the bank's id for them or,
    failing that, by their order.
    """
    seen: Counter[Line] = Counter()
    ids = []
    for line in lines:
        seen[line] += 1
        parts = [line.occurred_on, line.kind, line.amount, seen[line], line.description]
        if line.reference:
            parts = [line.occurred_on, line.kind, line.amount, line.reference]
        ids.append(uuid5(account_id, "|".join(map(str, parts))))
    return ids


def _account(db: Session, user: User, account_id: UUID, kind: MoneyKind) -> Account:
    account = db.scalar(
        select(Account).where(
            Account.user_id == user.id, Account.id == account_id, Account.kind == kind.value
        )
    )
    if account is None:
        raise AppError(404, "not_found", "That account no longer exists.")
    return account


def _likely_account(db: Session, user: User, statement: Statement) -> UUID | None:
    """The account this statement went to last time, or the only one named after its bank."""
    accounts = list(
        db.scalars(
            select(Account).where(
                Account.user_id == user.id, Account.kind == _kind(statement).value
            )
        )
    )
    used = [account.id for account in accounts if account.statement_key == _key(statement)]
    bank = statement.issuer.split()[0].lower()
    named = [
        account.id
        for account in accounts
        if not account.archived
        and account.statement_key is None
        and bank in account.name.lower().split()
    ]
    return used[0] if used else named[0] if len(named) == 1 else None


def preview(db: Session, user: User, data: PreviewIn) -> PreviewOut:
    statement = _read(user, data)
    lines = statement.lines
    account_id = None
    if not data.new_account:
        account_id = data.account_id or _likely_account(db, user, statement)
    imported: set[int] = set()
    entered: dict[int, EnteredOut] = {}
    if account_id:
        _account(db, user, account_id, _kind(statement))
        imported, entered = _already_there(db, user, account_id, lines)
    fresh = [index for index in range(len(lines)) if index not in imported and index not in entered]
    settles = _settles(db, user, lines, fresh)

    keys = {account.key: account.id for account in ledger.list_categories(db, user)}
    learned = _learned(db, user, account_id, {line.description for line in lines})
    money = [item for item in ledger.list_accounts(db, user) if not item.archived]
    cash = next((item.id for item in money if item.kind == MoneyKind.CASH), None)
    bank = next((item.id for item in money if item.kind == MoneyKind.BANK), None)
    amounts: dict[str, list[int]] = defaultdict(list)
    for line in lines:
        amounts[line.description].append(line.amount)

    def suggest(line: Line) -> tuple[UUID | None, UUID | None]:
        """A category or another account, never both."""
        if known := learned.get((line.money_in, line.description)):
            return known
        if line.kind == LineKind.PAYMENT:
            return None, bank
        if line.description == "ATM withdrawal":
            return None, cash
        typical = int(median(amounts[line.description]))
        return keys.get(guess(line, typical) or ""), None

    result = []
    for index, line in enumerate(lines):
        category_id, other_account_id = suggest(line)
        due = settles.get(index)
        status: Literal["new", "imported", "entered"] = "new"
        if index in imported:
            status = "imported"
        elif index in entered:
            status = "entered"
        result.append(
            LineOut(
                index=index,
                occurred_on=line.occurred_on,
                description=line.description,
                amount=line.amount,
                kind=line.kind,
                money_in=line.money_in,
                category_id=due[0].category_id if due else category_id,
                other_account_id=None if due else other_account_id,
                settles=SettlesOut(commitment_id=due[0].id, due_on=due[1], name=due[0].name)
                if due
                else None,
                status=status,
                entered_as=entered.get(index),
            )
        )
    bill = None
    if isinstance(statement, CardStatement) and statement.due_on:
        bill = BillOut(
            due_on=statement.due_on,
            total_due=statement.total_due,
            later=statement.closing - statement.total_due,
            loans=len(statement.loans),
        )
    return PreviewOut(
        account_kind="card" if isinstance(statement, CardStatement) else "bank",
        issuer=statement.issuer,
        digits=statement.digits,
        statement_on=statement.statement_on,
        closing=_balance(statement),
        bill=bill,
        account_id=account_id,
        lines=result,
    )


def _settles(
    db: Session, user: User, lines: list[Line], fresh: list[int]
) -> dict[int, tuple[Commitment, date]]:
    """Planned bills and income these lines look like: the same amount, at about that time."""
    if not fresh:
        return {}
    settled = commitments.settled_months(db, user)
    until = max(lines[index].occurred_on for index in fresh) + DUE_NEARBY
    open_dues = [
        (item, due)
        for item in commitments.active(db, user)
        for due in commitments.unsettled(item, settled, until)
    ]
    found = {}
    for index in fresh:
        line = lines[index]
        near = [
            (item, due)
            for item, due in open_dues
            if item.amount == line.amount
            and (item.kind == CommitmentKind.INCOME) == line.money_in
            and abs(due - line.occurred_on) <= DUE_NEARBY
        ]
        if near:
            found[index] = min(near, key=lambda match: abs(match[1] - line.occurred_on))
            open_dues.remove(found[index])
    return found


def _learned(
    db: Session, user: User, account_id: UUID | None, names: set[str]
) -> dict[tuple[bool, str], tuple[UUID | None, UUID | None]]:
    """Where the user last put each of these names: a category, another account or a person."""
    rows = db.execute(
        select(Transaction.note, Posting.amount, Account.id, Account.kind)
        .join(Posting, Posting.transaction_id == Transaction.id)
        .join(Account, Account.id == Posting.account_id)
        .where(
            Transaction.user_id == user.id,
            Transaction.note.in_(names),
            Transaction.kind.in_(ENTERED_KINDS),
            Account.archived.is_(False),
            or_(
                Account.kind.not_in(PAYER_KINDS),
                # For a transfer, the side that isn't this statement's account.
                (Transaction.kind == TransactionKind.TRANSFER) & (Account.id != account_id),
            ),
            is_live(),
        )
        .order_by(Transaction.created_at)
    )
    # Money going into the other side came out of the account, and the reverse.
    return {
        (amount < 0, note): (None, other_id) if kind in PAYER_KINDS else (other_id, None)
        for note, amount, other_id, kind in rows
    }


def _already_there(
    db: Session, user: User, account_id: UUID, lines: list[Line]
) -> tuple[set[int], dict[int, EnteredOut]]:
    """Lines imported before, even if since changed, and ones that look like other entries."""
    if not lines:
        return set(), {}
    ids = entry_ids(account_id, lines)
    known = set(
        db.scalars(
            select(Transaction.id).where(Transaction.user_id == user.id, Transaction.id.in_(ids))
        )
    )
    imported = {index for index, entry_id in enumerate(ids) if entry_id in known}
    days = [line.occurred_on for line in lines]
    candidates = [
        (day, int(amount), note)
        for day, amount, note in db.execute(
            select(Transaction.occurred_on, Posting.amount, Transaction.note)
            .join(Posting, Posting.transaction_id == Transaction.id)
            .where(
                Transaction.user_id == user.id,
                Posting.account_id == account_id,
                Transaction.kind.in_(ENTERED_KINDS),
                Transaction.occurred_on.between(min(days) - NEARBY, max(days) + NEARBY),
                Transaction.id.not_in(ids),
                is_live(),
            )
        )
    ]
    entered = {}
    for index, line in enumerate(lines):
        if index in imported:
            continue
        effect = line.amount if line.money_in else -line.amount
        near = [
            entry
            for entry in candidates
            if entry[1] == effect and abs(entry[0] - line.occurred_on) <= NEARBY
        ]
        if near:
            # Each entry can only account for one line.
            found = min(near, key=lambda entry: abs(entry[0] - line.occurred_on))
            candidates.remove(found)
            entered[index] = EnteredOut(occurred_on=found[0], note=found[2])
    return imported, entered


def import_statement(db: Session, user: User, data: ImportIn) -> ImportOut:
    # Read again rather than trusting figures sent back by the browser.
    statement = _read(user, data)
    kind = _kind(statement)
    if data.new_account_name:
        new = AccountIn(
            id=data.account_id,
            kind=kind,
            name=data.new_account_name,
            balance=_balance(statement),
        )
        ledger.create_account(db, user, new)
    account = _account(db, user, data.account_id, kind)
    account.statement_key = _key(statement)
    ids = entry_ids(account.id, statement.lines)
    if any(choice.index >= len(ids) for choice in data.lines):
        raise AppError(422, "bad_line", "That line isn't in this statement.")
    entries = [
        _entry(ids[choice.index], account.id, statement.lines[choice.index], choice)
        for choice in data.lines
    ]
    added = ledger.import_entries(db, user, entries)
    if isinstance(statement, CardStatement):
        if statement.due_on:
            _save_bill(db, user, account.id, statement)
            _save_loans(db, user, account.id, statement)
    else:
        ledger.match_balance(db, user, account.id, statement.closing, statement.statement_on)
    return ImportOut(added=added)


def _save_bill(db: Session, user: User, account_id: UUID, statement: CardStatement) -> None:
    bill = {
        "due_on": statement.due_on,
        "total_due": statement.total_due,
        "minimum_due": statement.minimum_due,
        "closing": statement.closing,
        "typed": False,
    }
    # The real bill takes the place of one typed for the same month, whose date may be a bit off.
    db.execute(
        delete(CardBill).where(
            CardBill.account_id == account_id,
            CardBill.typed,
            CardBill.statement_on < statement.statement_on + SAME_BILL,
        )
    )
    db.execute(
        insert(CardBill)
        .values(user_id=user.id, account_id=account_id, statement_on=statement.statement_on, **bill)
        .on_conflict_do_update(
            index_elements=[CardBill.account_id, CardBill.statement_on], set_=bill
        )
    )


def type_bill(db: Session, user: User, account_id: UUID, data: CardBillIn) -> None:
    account = _account(db, user, account_id, MoneyKind.CARD)
    if data.statement_on > today_in(user.timezone):
        raise AppError(422, "not_yet", "The bill date can't be in the future.")
    read_on = db.scalar(
        select(func.max(CardBill.statement_on)).where(
            CardBill.account_id == account.id, CardBill.typed.is_(False)
        )
    )
    if read_on and data.statement_on < read_on + SAME_BILL:
        raise AppError(409, "has_statement", "That bill is already here, from your statement.")
    remove_typed_bill(db, user, account.id)
    db.add(
        CardBill(
            user_id=user.id,
            account_id=account.id,
            statement_on=data.statement_on,
            due_on=data.due_on,
            total_due=data.total_due,
            minimum_due=data.minimum_due,
            closing=data.total_due + data.later,
            typed=True,
        )
    )


def remove_typed_bill(db: Session, user: User, account_id: UUID) -> None:
    account = _account(db, user, account_id, MoneyKind.CARD)
    db.execute(delete(CardBill).where(CardBill.account_id == account.id, CardBill.typed))


def _save_loans(db: Session, user: User, account_id: UUID, statement: CardStatement) -> None:
    seen: Counter[tuple[date, int]] = Counter()
    for loan in statement.loans:
        alike = (loan.booked_on, loan.months)
        now = {
            "paid": loan.paid,
            "monthly": loan.monthly,
            "outstanding": loan.outstanding,
            "statement_on": statement.statement_on,
        }
        db.execute(
            insert(CardLoan)
            .values(
                user_id=user.id,
                account_id=account_id,
                booked_on=loan.booked_on,
                months=loan.months,
                position=seen[alike],
                **now,
            )
            .on_conflict_do_update(
                index_elements=[
                    CardLoan.account_id,
                    CardLoan.booked_on,
                    CardLoan.months,
                    CardLoan.position,
                ],
                set_=now,
                # An older statement imported later must not turn back the count.
                where=CardLoan.statement_on <= statement.statement_on,
            )
        )
        seen[alike] += 1


def list_loans(db: Session, user: User) -> list[CardLoanOut]:
    """EMIs still running on each card's latest statement."""
    latest = (
        select(func.max(CardBill.statement_on))
        .where(CardBill.account_id == CardLoan.account_id, CardBill.typed.is_(False))
        .scalar_subquery()
    )
    loans = db.scalars(
        select(CardLoan)
        .join(Account, Account.id == CardLoan.account_id)
        .where(
            CardLoan.user_id == user.id,
            Account.archived.is_(False),
            CardLoan.statement_on == latest,
            CardLoan.paid < CardLoan.months,
        )
        .order_by(CardLoan.account_id, CardLoan.booked_on, CardLoan.months, CardLoan.position)
    )
    return [_loan_out(loan) for loan in loans]


def loan_dues(db: Session, user: User) -> list[tuple[date, int]]:
    """When each installment that isn't billed yet will have to be paid, and how much."""
    paid_by = {
        (bill.account_id, bill.statement_on): bill.due_on
        for bill in db.scalars(
            select(CardBill).where(CardBill.user_id == user.id, CardBill.typed.is_(False))
        )
    }
    loans = db.scalars(
        select(CardLoan).where(CardLoan.id.in_([x.id for x in list_loans(db, user)]))
    )
    return [
        (add_months(paid_by[loan.account_id, loan.statement_on], step), loan.monthly)
        for loan in loans
        for step in range(1, loan.months - loan.paid + 1)
    ]


def rename_loan(db: Session, user: User, loan_id: UUID, data: CardLoanUpdate) -> CardLoanOut:
    loan = db.scalar(select(CardLoan).where(CardLoan.user_id == user.id, CardLoan.id == loan_id))
    if loan is None:
        raise AppError(404, "not_found", "That EMI no longer exists.")
    loan.name = data.name
    return _loan_out(loan)


def _loan_out(loan: CardLoan) -> CardLoanOut:
    left = loan.months - loan.paid
    return CardLoanOut(
        id=loan.id,
        account_id=loan.account_id,
        name=loan.name,
        booked_on=loan.booked_on,
        months=loan.months,
        left=left,
        monthly=loan.monthly,
        outstanding=loan.outstanding,
        last_bill_on=add_months(loan.statement_on, left),
    )


def _entry(entry_id: UUID, account_id: UUID, line: Line, choice: LineIn) -> TransactionIn:
    other = choice.other_account_id
    if (choice.category_id is None) == (other is None):
        raise AppError(422, "incomplete", f"Choose where {line.description} belongs.")
    if other == account_id:
        raise AppError(422, "same_account", "Money can't move from an account to itself.")
    if (choice.commitment_id is None) != (choice.due_on is None) or (
        other and choice.commitment_id
    ):
        raise AppError(422, "incomplete", f"Choose what {line.description} pays for.")
    entry = {
        "id": entry_id,
        "amount": line.amount,
        "occurred_on": line.occurred_on,
        "note": line.description,
    }
    if other:
        source, target = (other, account_id) if line.money_in else (account_id, other)
        entry |= {"kind": "transfer", "account_id": source, "to_account_id": target}
    else:
        entry |= {
            "kind": "income" if line.money_in else "expense",
            "account_id": account_id,
            "category_id": choice.category_id,
            "commitment_id": choice.commitment_id,
            "due_on": choice.due_on,
        }
    return TransactionIn.model_validate(entry)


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
