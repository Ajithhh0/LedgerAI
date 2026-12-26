"""The ledger. Money is always whole minor units (paise), and positive means "into".

Everything money moves between is an account: your bank and cards, but also each category.
Buying lunch for ₹120 posts +12000 to Takeout and -12000 to the bank. People you share costs
with are accounts too: above zero they owe you, below it you owe them. The postings of a
transaction add up to zero, so money can never appear or vanish. The database enforces
that, and refuses to change or delete what was posted (see the ledger migration).
"""

from datetime import date, datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from budget_api.core.db import Base


class AccountKind(StrEnum):
    BANK = "bank"
    CASH = "cash"
    CARD = "card"
    PERSON = "person"
    EXPENSE = "expense"
    INCOME = "income"
    EQUITY = "equity"


# Accounts that hold the user's money or debt. The others are categories and balancing.
MONEY_KINDS = (AccountKind.BANK, AccountKind.CASH, AccountKind.CARD)
# Where a payment can come from: someone else may have paid for you.
PAYER_KINDS = (*MONEY_KINDS, AccountKind.PERSON)


class TransactionKind(StrEnum):
    EXPENSE = "expense"
    INCOME = "income"
    TRANSFER = "transfer"
    OPENING = "opening"
    ADJUSTMENT = "adjustment"
    REVERSAL = "reversal"


class Account(Base):
    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('bank', 'cash', 'card', 'person', 'expense', 'income', 'equity')",
            name="kind",
        ),
        # Target for the composite foreign key that keeps postings within one user.
        UniqueConstraint("user_id", "id"),
        UniqueConstraint("user_id", "key"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(60))
    # Set on built-in categories, so rules can find "takeout" whatever it is named.
    key: Mapped[str | None] = mapped_column(String(32))
    sort: Mapped[int] = mapped_column(default=0, server_default="0")
    # Which statements belong here, e.g. "Federal Bank 1234". Set by the first import.
    statement_key: Mapped[str | None] = mapped_column(String(60))
    archived: Mapped[bool] = mapped_column(default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('expense', 'income', 'transfer', 'opening', 'adjustment', 'reversal')",
            name="kind",
        ),
        CheckConstraint("(kind = 'reversal') = (reverses_id IS NOT NULL)", name="reversal_target"),
        UniqueConstraint("user_id", "id"),
        # A transaction can be reversed once. NULLs do not collide.
        UniqueConstraint("reverses_id"),
        ForeignKeyConstraint(
            ["user_id", "reverses_id"], ["transactions.user_id", "transactions.id"]
        ),
        CheckConstraint("(commitment_id IS NULL) = (due_on IS NULL)", name="settles_a_due_date"),
        ForeignKeyConstraint(
            ["user_id", "commitment_id"],
            ["commitments.user_id", "commitments.id"],
            deferrable=True,
            initially="DEFERRED",
        ),
        Index("ix_transactions_commitment", "commitment_id"),
        Index("ix_transactions_user_listing", "user_id", "occurred_on", "created_at", "id"),
    )

    # Chosen by the client, so sending the same entry twice records it once.
    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    occurred_on: Mapped[date]
    note: Mapped[str] = mapped_column(String(200), default="")
    currency: Mapped[str] = mapped_column(String(3))
    reverses_id: Mapped[UUID | None]
    # The bill, EMI or income this settles, and which of its due dates.
    commitment_id: Mapped[UUID | None]
    due_on: Mapped[date | None]
    # Wall clock, not transaction start, so entries saved together keep their order.
    created_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())

    postings: Mapped[list["Posting"]] = relationship(lazy="selectin", order_by="Posting.amount")


class AlreadyCounted(Base):
    """An imported entry from before an account's balance was stated, so already part of it.

    A correction cancels what such entries do to the balance. This says which one, so that
    changing or deleting the entry later changes the correction too, and not the balance.
    """

    __tablename__ = "already_counted"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "transaction_id"],
            ["transactions.user_id", "transactions.id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["user_id", "account_id"], ["accounts.user_id", "accounts.id"], ondelete="CASCADE"
        ),
        Index("ix_already_counted_correction", "correction_id"),
    )

    transaction_id: Mapped[UUID] = mapped_column(primary_key=True)
    account_id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID]
    # None while the entries it covers add up to nothing.
    correction_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("transactions.id", ondelete="SET NULL")
    )


class Posting(Base):
    __tablename__ = "postings"
    __table_args__ = (
        CheckConstraint("amount <> 0", name="amount_nonzero"),
        ForeignKeyConstraint(
            ["user_id", "transaction_id"],
            ["transactions.user_id", "transactions.id"],
            ondelete="CASCADE",
        ),
        # Checked at commit: deleting a user removes accounts and postings in one go.
        ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            deferrable=True,
            initially="DEFERRED",
        ),
        Index("ix_postings_account", "account_id"),
        Index("ix_postings_transaction", "transaction_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID]
    transaction_id: Mapped[UUID]
    account_id: Mapped[UUID]
    amount: Mapped[int] = mapped_column(BigInteger)
