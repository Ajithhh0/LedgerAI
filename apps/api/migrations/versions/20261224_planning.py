"""Bills, EMIs, limits, check-ins and piggy banks"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "da7fe139b8d3"
down_revision: str | None = "7a86a617e485"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "budget_settings",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("buffer", sa.BigInteger(), nullable=False),
        sa.Column("round_up_to", sa.BigInteger(), nullable=False),
        sa.CheckConstraint("buffer >= 0", name=op.f("ck_budget_settings_buffer_not_negative")),
        sa.CheckConstraint(
            "round_up_to >= 0", name=op.f("ck_budget_settings_round_up_not_negative")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_budget_settings_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_budget_settings")),
    )
    op.create_table(
        "check_ins",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("ate_out", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_check_ins_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("user_id", "day", name=op.f("pk_check_ins")),
    )
    op.create_table(
        "piggy_banks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("target", sa.BigInteger(), nullable=True),
        sa.Column("monthly", sa.BigInteger(), nullable=False),
        sa.Column("archived", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("monthly >= 0", name=op.f("ck_piggy_banks_monthly_not_negative")),
        sa.CheckConstraint("target > 0", name=op.f("ck_piggy_banks_target_positive")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_piggy_banks_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_piggy_banks")),
        sa.UniqueConstraint("user_id", "id", name=op.f("uq_piggy_banks_user_id_id")),
    )
    op.create_table(
        "commitments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("first_due_on", sa.Date(), nullable=False),
        sa.Column("every_months", sa.Integer(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.Column("installments", sa.Integer(), nullable=True),
        sa.Column("principal", sa.BigInteger(), nullable=True),
        sa.Column("annual_rate_bp", sa.Integer(), nullable=True),
        sa.Column("archived", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(kind = 'emi') = (installments IS NOT NULL)",
            name=op.f("ck_commitments_emi_installments"),
        ),
        sa.CheckConstraint("kind IN ('bill', 'emi', 'income')", name=op.f("ck_commitments_kind")),
        sa.CheckConstraint(
            "(principal IS NULL) = (annual_rate_bp IS NULL)",
            name=op.f("ck_commitments_loan_details"),
        ),
        sa.CheckConstraint("amount > 0", name=op.f("ck_commitments_amount_positive")),
        sa.CheckConstraint(
            "every_months IN (1, 2, 3, 6, 12)", name=op.f("ck_commitments_every_months")
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_commitments_user_id_account_id"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "category_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_commitments_user_id_category_id"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_commitments_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_commitments")),
        sa.UniqueConstraint("user_id", "id", name=op.f("uq_commitments_user_id_id")),
    )
    op.create_table(
        "limit_changes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=True),
        sa.Column("reason", sa.String(length=300), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("effective_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("amount > 0", name=op.f("ck_limit_changes_amount_positive")),
        sa.ForeignKeyConstraint(
            ["user_id", "category_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_limit_changes_user_id_category_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_limit_changes")),
    )
    op.create_index(
        "ix_limit_changes_lookup",
        "limit_changes",
        ["user_id", "category_id", "effective_at"],
        unique=False,
    )
    op.create_table(
        "piggy_moves",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("piggy_bank_id", sa.Uuid(), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("note", sa.String(length=200), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "source IN ('manual', 'leftover', 'round_up')", name=op.f("ck_piggy_moves_source")
        ),
        sa.CheckConstraint("amount <> 0", name=op.f("ck_piggy_moves_amount_nonzero")),
        sa.ForeignKeyConstraint(
            ["user_id", "piggy_bank_id"],
            ["piggy_banks.user_id", "piggy_banks.id"],
            name=op.f("fk_piggy_moves_user_id_piggy_bank_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_piggy_moves")),
    )
    op.create_index("ix_piggy_moves_piggy", "piggy_moves", ["piggy_bank_id"], unique=False)
    op.create_table(
        "commitment_skips",
        sa.Column("commitment_id", sa.Uuid(), nullable=False),
        sa.Column("due_on", sa.Date(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "commitment_id"],
            ["commitments.user_id", "commitments.id"],
            name=op.f("fk_commitment_skips_user_id_commitment_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("commitment_id", "due_on", name=op.f("pk_commitment_skips")),
    )
    op.add_column("transactions", sa.Column("commitment_id", sa.Uuid(), nullable=True))
    op.add_column("transactions", sa.Column("due_on", sa.Date(), nullable=True))
    op.create_index("ix_transactions_commitment", "transactions", ["commitment_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_transactions_user_id_commitment_id"),
        "transactions",
        "commitments",
        ["user_id", "commitment_id"],
        ["user_id", "id"],
        initially="DEFERRED",
        deferrable=True,
    )
    op.create_check_constraint(
        op.f("ck_transactions_settles_a_due_date"),
        "transactions",
        "(commitment_id IS NULL) = (due_on IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_transactions_settles_a_due_date"), "transactions", type_="check")
    op.drop_constraint(
        op.f("fk_transactions_user_id_commitment_id"), "transactions", type_="foreignkey"
    )
    op.drop_index("ix_transactions_commitment", table_name="transactions")
    op.drop_column("transactions", "due_on")
    op.drop_column("transactions", "commitment_id")
    op.drop_table("commitment_skips")
    op.drop_index("ix_piggy_moves_piggy", table_name="piggy_moves")
    op.drop_table("piggy_moves")
    op.drop_index("ix_limit_changes_lookup", table_name="limit_changes")
    op.drop_table("limit_changes")
    op.drop_table("commitments")
    op.drop_table("piggy_banks")
    op.drop_table("check_ins")
    op.drop_table("budget_settings")
