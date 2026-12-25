"""What each imported card statement asked for"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "93433ceae401"
down_revision: str | None = "da7fe139b8d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "card_bills",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("issuer", sa.String(length=40), nullable=False),
        sa.Column("digits", sa.String(length=4), nullable=False),
        sa.Column("statement_on", sa.Date(), nullable=False),
        sa.Column("due_on", sa.Date(), nullable=False),
        sa.Column("total_due", sa.BigInteger(), nullable=False),
        sa.Column("minimum_due", sa.BigInteger(), nullable=False),
        sa.Column("closing", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "total_due >= 0 AND closing >= total_due", name=op.f("ck_card_bills_amounts")
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_card_bills_user_id_account_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_bills")),
        sa.UniqueConstraint(
            "account_id", "statement_on", name=op.f("uq_card_bills_account_id_statement_on")
        ),
    )
    op.create_index(op.f("ix_card_bills_user_id"), "card_bills", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_card_bills_user_id"), table_name="card_bills")
    op.drop_table("card_bills")
