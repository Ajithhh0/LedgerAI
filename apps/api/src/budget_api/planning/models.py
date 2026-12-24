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
from sqlalchemy.orm import Mapped, mapped_column

from budget_api.core.db import Base


class CommitmentKind(StrEnum):
    BILL = "bill"
    EMI = "emi"
    INCOME = "income"


class Commitment(Base):
    """Money that is due regularly: a bill, an EMI, or income such as salary.

    Only the rule is stored. Due dates are worked out from it, and whether one is paid comes
    from the ledger entry that settles it.
    """

    __tablename__ = "commitments"
    __table_args__ = (
        CheckConstraint("kind IN ('bill', 'emi', 'income')", name="kind"),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("every_months IN (1, 2, 3, 6, 12)", name="every_months"),
        CheckConstraint("(kind = 'emi') = (installments IS NOT NULL)", name="emi_installments"),
        CheckConstraint("(principal IS NULL) = (annual_rate_bp IS NULL)", name="loan_details"),
        UniqueConstraint("user_id", "id"),
        ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            deferrable=True,
            initially="DEFERRED",
        ),
        ForeignKeyConstraint(
            ["user_id", "category_id"],
            ["accounts.user_id", "accounts.id"],
            deferrable=True,
            initially="DEFERRED",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8))
    name: Mapped[str] = mapped_column(String(60))
    amount: Mapped[int] = mapped_column(BigInteger)
    first_due_on: Mapped[date]
    every_months: Mapped[int]
    account_id: Mapped[UUID]
    category_id: Mapped[UUID]
    # For EMIs, counted from first_due_on. Principal and rate are optional extras.
    installments: Mapped[int | None]
    principal: Mapped[int | None] = mapped_column(BigInteger)
    annual_rate_bp: Mapped[int | None]
    archived: Mapped[bool] = mapped_column(default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CommitmentSkip(Base):
    """A due date the user said won't happen, such as a month without a bill."""

    __tablename__ = "commitment_skips"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "commitment_id"],
            ["commitments.user_id", "commitments.id"],
            ondelete="CASCADE",
        ),
    )

    commitment_id: Mapped[UUID] = mapped_column(primary_key=True)
    due_on: Mapped[date] = mapped_column(primary_key=True)
    user_id: Mapped[UUID]


class LimitChange(Base):
    """A request to set a category's monthly limit. The newest one in effect applies."""

    __tablename__ = "limit_changes"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        ForeignKeyConstraint(
            ["user_id", "category_id"], ["accounts.user_id", "accounts.id"], ondelete="CASCADE"
        ),
        Index("ix_limit_changes_lookup", "user_id", "category_id", "effective_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID]
    category_id: Mapped[UUID]
    amount: Mapped[int | None] = mapped_column(BigInteger)  # None removes the limit
    reason: Mapped[str] = mapped_column(String(300))
    requested_at: Mapped[datetime]
    effective_at: Mapped[datetime]
    cancelled_at: Mapped[datetime | None]


class BudgetSettings(Base):
    __tablename__ = "budget_settings"
    __table_args__ = (
        CheckConstraint("buffer >= 0", name="buffer_not_negative"),
        CheckConstraint("round_up_to >= 0", name="round_up_not_negative"),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    buffer: Mapped[int] = mapped_column(BigInteger, default=0)
    round_up_to: Mapped[int] = mapped_column(BigInteger, default=0)  # 0 turns it off


class CheckIn(Base):
    """The user's own answer for a day: did they eat out or order in?"""

    __tablename__ = "check_ins"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(primary_key=True)
    ate_out: Mapped[bool]


class PiggyBank(Base):
    """Money set aside for something. It stays in the bank, but the budget stops offering it."""

    __tablename__ = "piggy_banks"
    __table_args__ = (
        CheckConstraint("target > 0", name="target_positive"),
        CheckConstraint("monthly >= 0", name="monthly_not_negative"),
        UniqueConstraint("user_id", "id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(60))
    target: Mapped[int | None] = mapped_column(BigInteger)
    monthly: Mapped[int] = mapped_column(BigInteger, default=0)
    archived: Mapped[bool] = mapped_column(default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class MoveSource(StrEnum):
    MANUAL = "manual"
    LEFTOVER = "leftover"
    ROUND_UP = "round_up"


class PiggyMove(Base):
    """Money put in (positive) or taken out (negative). What a piggy holds is their sum."""

    __tablename__ = "piggy_moves"
    __table_args__ = (
        CheckConstraint("amount <> 0", name="amount_nonzero"),
        CheckConstraint("source IN ('manual', 'leftover', 'round_up')", name="source"),
        ForeignKeyConstraint(
            ["user_id", "piggy_bank_id"],
            ["piggy_banks.user_id", "piggy_banks.id"],
            ondelete="CASCADE",
        ),
        Index("ix_piggy_moves_piggy", "piggy_bank_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID]
    piggy_bank_id: Mapped[UUID]
    amount: Mapped[int] = mapped_column(BigInteger)
    source: Mapped[str] = mapped_column(String(16))
    note: Mapped[str] = mapped_column(String(200), default="")
    day: Mapped[date]
    created_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())
