"""EMIs on cards, read from statements"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "26974bef2d01"
down_revision: str | None = "fff3223820fa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "card_loans",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("booked_on", sa.Date(), nullable=False),
        sa.Column("months", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=True),
        sa.Column("paid", sa.Integer(), nullable=False),
        sa.Column("monthly", sa.BigInteger(), nullable=False),
        sa.Column("outstanding", sa.BigInteger(), nullable=False),
        sa.Column("statement_on", sa.Date(), nullable=False),
        sa.CheckConstraint("paid BETWEEN 0 AND months", name=op.f("ck_card_loans_paid")),
        sa.ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_card_loans_user_id_account_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_loans")),
        sa.UniqueConstraint(
            "account_id",
            "booked_on",
            "months",
            "position",
            name=op.f("uq_card_loans_account_id_booked_on_months_position"),
        ),
    )
    op.create_index(op.f("ix_card_loans_user_id"), "card_loans", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_card_loans_user_id"), table_name="card_loans")
    op.drop_table("card_loans")
