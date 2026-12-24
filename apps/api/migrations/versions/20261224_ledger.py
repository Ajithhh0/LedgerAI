"""Double-entry ledger, with its rules enforced by the database"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7a86a617e485"
down_revision: str | None = "b52156c8e3cd"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# Runs at commit, once all of a transaction's postings are in.
CHECK_BALANCED = """
CREATE FUNCTION check_transaction_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    tx uuid := CASE TG_TABLE_NAME WHEN 'transactions' THEN (to_jsonb(NEW)->>'id')::uuid
                                  ELSE (to_jsonb(NEW)->>'transaction_id')::uuid END;
    lines int;
    total numeric;
BEGIN
    SELECT count(*), coalesce(sum(amount), 0) INTO lines, total
    FROM postings WHERE transaction_id = tx;
    IF lines < 2 OR total <> 0 THEN
        RAISE EXCEPTION 'transaction % is not balanced: % postings, total %', tx, lines, total
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$
"""

# Deleting a user still works: that arrives here through a cascade, one trigger deeper.
KEEP_HISTORY = """
CREATE FUNCTION keep_ledger_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'ledger entries cannot be changed; post a reversal instead'
        USING ERRCODE = 'restrict_violation';
END $$
"""

# What users who signed up before this migration get. Later sign-ups: ledger/categories.py.
CATEGORIES = [
    ("expense", "groceries", "Groceries"),
    ("expense", "takeout", "Takeout & eating out"),
    ("expense", "tea_snacks", "Tea & snacks"),
    ("expense", "transport", "Transport"),
    ("expense", "fuel", "Fuel"),
    ("expense", "bills", "Bills & recharges"),
    ("expense", "rent", "Rent"),
    ("expense", "emi", "EMIs & loans"),
    ("expense", "shopping", "Shopping"),
    ("expense", "health", "Health"),
    ("expense", "entertainment", "Entertainment"),
    ("expense", "travel", "Travel"),
    ("expense", "education", "Education"),
    ("expense", "gifts", "Gifts & family"),
    ("expense", "other_expense", "Other"),
    ("income", "salary", "Salary"),
    ("income", "interest", "Interest & cashback"),
    ("income", "other_income", "Other income"),
    ("equity", "balancing", "Opening balances & corrections"),
]


def upgrade() -> None:
    op.create_table(
        "accounts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("key", sa.String(length=32), nullable=True),
        sa.Column("sort", sa.Integer(), server_default="0", nullable=False),
        sa.Column("archived", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('bank', 'cash', 'card', 'expense', 'income', 'equity')",
            name=op.f("ck_accounts_kind"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_accounts_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_accounts")),
        sa.UniqueConstraint("user_id", "id", name=op.f("uq_accounts_user_id_id")),
        sa.UniqueConstraint("user_id", "key", name=op.f("uq_accounts_user_id_key")),
    )
    op.create_table(
        "transactions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("occurred_on", sa.Date(), nullable=False),
        sa.Column("note", sa.String(length=200), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("reverses_id", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(kind = 'reversal') = (reverses_id IS NOT NULL)",
            name=op.f("ck_transactions_reversal_target"),
        ),
        sa.CheckConstraint(
            "kind IN ('expense', 'income', 'transfer', 'opening', 'adjustment', 'reversal')",
            name=op.f("ck_transactions_kind"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "reverses_id"],
            ["transactions.user_id", "transactions.id"],
            name=op.f("fk_transactions_user_id_reverses_id"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_transactions_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_transactions")),
        sa.UniqueConstraint("reverses_id", name=op.f("uq_transactions_reverses_id")),
        sa.UniqueConstraint("user_id", "id", name=op.f("uq_transactions_user_id_id")),
    )
    op.create_index(
        "ix_transactions_user_listing",
        "transactions",
        ["user_id", "occurred_on", "created_at", "id"],
        unique=False,
    )
    op.create_table(
        "postings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("transaction_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.CheckConstraint("amount <> 0", name=op.f("ck_postings_amount_nonzero")),
        sa.ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_postings_user_id_account_id"),
            deferrable=True,
            initially="DEFERRED",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "transaction_id"],
            ["transactions.user_id", "transactions.id"],
            name=op.f("fk_postings_user_id_transaction_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_postings")),
    )
    op.create_index("ix_postings_account", "postings", ["account_id"], unique=False)
    op.create_index("ix_postings_transaction", "postings", ["transaction_id"], unique=False)

    op.execute(CHECK_BALANCED)
    op.execute(KEEP_HISTORY)
    for table in ("transactions", "postings"):
        op.execute(
            f"CREATE CONSTRAINT TRIGGER {table}_balanced AFTER INSERT ON {table} "
            "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW "
            "EXECUTE FUNCTION check_transaction_balanced()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION keep_ledger_history()"
        )

    add_category = sa.text(
        "INSERT INTO accounts (id, user_id, kind, key, name, sort) "
        "SELECT gen_random_uuid(), id, :kind, :key, :name, :sort FROM users"
    )
    for sort, (kind, key, name) in enumerate(CATEGORIES):
        op.execute(add_category.bindparams(kind=kind, key=key, name=name, sort=sort))


def downgrade() -> None:
    op.drop_index("ix_postings_transaction", table_name="postings")
    op.drop_index("ix_postings_account", table_name="postings")
    op.drop_table("postings")
    op.drop_index("ix_transactions_user_listing", table_name="transactions")
    op.drop_table("transactions")
    op.drop_table("accounts")
    op.execute("DROP FUNCTION check_transaction_balanced()")
    op.execute("DROP FUNCTION keep_ledger_history()")
