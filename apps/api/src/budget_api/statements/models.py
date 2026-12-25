from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, CheckConstraint, ForeignKeyConstraint, String, UniqueConstraint
from sqlalchemy import func as sql
from sqlalchemy.orm import Mapped, mapped_column

from budget_api.core.db import Base


class CardBill(Base):
    """What an imported card statement asked for. The entries themselves are in the ledger."""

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
    issuer: Mapped[str] = mapped_column(String(40))
    digits: Mapped[str] = mapped_column(String(4))
    statement_on: Mapped[date]
    due_on: Mapped[date]
    total_due: Mapped[int] = mapped_column(BigInteger)
    minimum_due: Mapped[int] = mapped_column(BigInteger)
    closing: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(server_default=sql.now())
