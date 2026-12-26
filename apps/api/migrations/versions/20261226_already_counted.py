"""Which imported entries were already in a balance"""

from collections.abc import Sequence
from uuid import UUID, uuid5

import sqlalchemy as sa
from alembic import op

revision: str = "a93d50c1e7f4"
down_revision: str | None = "7c4e19d2ab60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "already_counted",
        sa.Column("transaction_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("correction_id", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(
            ["correction_id"],
            ["transactions.id"],
            name=op.f("fk_already_counted_correction_id"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "account_id"],
            ["accounts.user_id", "accounts.id"],
            name=op.f("fk_already_counted_user_id_account_id"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "transaction_id"],
            ["transactions.user_id", "transactions.id"],
            name=op.f("fk_already_counted_user_id_transaction_id"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("transaction_id", "account_id", name=op.f("pk_already_counted")),
    )
    op.create_index("ix_already_counted_correction", "already_counted", ["correction_id"])
    _fill_in()


def _fill_in() -> None:
    """Find what each past correction covered. Its id was made from theirs, which proves it."""
    db = op.get_bind()
    corrections = db.execute(
        sa.text(
            "SELECT c.id, c.user_id, c.created_at, p.account_id FROM transactions c"
            " JOIN postings p ON p.transaction_id = c.id"
            " JOIN accounts a ON a.id = p.account_id AND a.kind IN ('bank', 'cash', 'card')"
            " WHERE c.kind = 'adjustment' AND c.note = 'Imported, already in your balance'"
        )
    ).all()
    for correction_id, user_id, made_at, account_id in corrections:
        entries = db.execute(
            sa.text(
                "SELECT t.id, t.occurred_on FROM transactions t"
                " JOIN postings p ON p.transaction_id = t.id AND p.account_id = :account"
                " WHERE t.kind IN ('expense', 'income', 'transfer')"
                " AND t.created_at BETWEEN :made - interval '5 minutes' AND :made"
            ),
            {"account": account_id, "made": made_at},
        ).all()
        for last_day in sorted({day for _, day in entries}, reverse=True):
            covered = [entry_id for entry_id, day in entries if day <= last_day]
            if uuid5(account_id, "|".join(sorted(map(str, covered)))) == correction_id:
                for entry_id in covered:
                    if now := _latest(db, user_id, account_id, entry_id):
                        db.execute(
                            sa.text(
                                "INSERT INTO already_counted"
                                " (transaction_id, account_id, user_id, correction_id)"
                                " VALUES (:entry, :account, :user, :correction)"
                            ),
                            {
                                "entry": now,
                                "account": account_id,
                                "user": user_id,
                                "correction": correction_id,
                            },
                        )
                break


def _latest(db: sa.Connection, user_id: UUID, account_id: UUID, entry_id: UUID) -> UUID | None:
    """The entry as it stands after any edits, unless they changed what it did to the account."""
    effect = sa.text(
        "SELECT sum(amount) FROM postings WHERE transaction_id = :entry AND account_id = :account"
    )
    first = db.scalar(effect, {"entry": entry_id, "account": account_id})
    while reversal := db.scalar(
        sa.text("SELECT id FROM transactions WHERE reverses_id = :entry"), {"entry": entry_id}
    ):
        others = db.scalars(
            sa.text(
                "SELECT id FROM transactions WHERE user_id = :user AND created_at >="
                " (SELECT created_at FROM transactions WHERE id = :reversal)"
            ),
            {"user": user_id, "reversal": reversal},
        )
        # An edit makes the reversal's id from the new entry's.
        found = next(
            (other for other in others if uuid5(other, "budget-planner") == reversal), None
        )
        if found is None:
            return None
        entry_id = found
    same = db.scalar(effect, {"entry": entry_id, "account": account_id}) == first
    return entry_id if same else None


def downgrade() -> None:
    op.drop_table("already_counted")
