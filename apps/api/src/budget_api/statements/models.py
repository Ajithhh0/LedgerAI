from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKeyConstraint,
    String,
    UniqueConstraint,
)
from sqlalchemy import func as sql
from sqlalchemy.orm import Mapped, mapped_column

from budget_api.core.db import Base


class CardBill(Base):
    """What a card's bill asked for: read from a statement, or typed until there is one."""

    __tablename__ = "card_bills"
    __table_args__ = (
        CheckConstraint("total_due >= 0 AND closing >= total_due", name="amounts"),
        UniqueConstraint("account_id", "statement_on"),
        ForeignKeyConstraint(
            ["user_id", "account_id"], ["accounts.user_id", "accounts.id"], ondelete="CASCADE"
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(index=True)
    account_id: Mapped[UUID]
    statement_on: Mapped[date]
    due_on: Mapped[date]
    total_due: Mapped[int] = mapped_column(BigInteger)
    minimum_due: Mapped[int] = mapped_column(BigInteger)
    closing: Mapped[int] = mapped_column(BigInteger)
    typed: Mapped[bool] = mapped_column(server_default=sql.false())
    created_at: Mapped[datetime] = mapped_column(server_default=sql.now())


class CardLoan(Base):
    """An EMI on a card, as its latest statement shows it. The card's bill already includes it."""

    __tablename__ = "card_loans"
    __table_args__ = (
        CheckConstraint("paid BETWEEN 0 AND months", name="paid"),
        # Statements give these no id. `position` tells apart ones alike in month and length.
        UniqueConstraint("account_id", "booked_on", "months", "position"),
        ForeignKeyConstraint(
            ["user_id", "account_id"], ["accounts.user_id", "accounts.id"], ondelete="CASCADE"
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(index=True)
    account_id: Mapped[UUID]
    booked_on: Mapped[date]
    months: Mapped[int]
    position: Mapped[int]
    name: Mapped[str | None] = mapped_column(String(60))  # the user's own; never overwritten
    paid: Mapped[int]
    monthly: Mapped[int] = mapped_column(BigInteger)
    outstanding: Mapped[int] = mapped_column(BigInteger)
    statement_on: Mapped[date]
