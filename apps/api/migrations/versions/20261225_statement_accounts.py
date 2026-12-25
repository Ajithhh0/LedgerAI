"""Remember on the account itself which statements belong to it"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "fff3223820fa"
down_revision: str | None = "93433ceae401"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("accounts", sa.Column("statement_key", sa.String(length=60), nullable=True))
    op.execute(
        "UPDATE accounts SET statement_key = card_bills.issuer || ' ' || card_bills.digits"
        " FROM card_bills WHERE card_bills.account_id = accounts.id"
    )
    op.drop_column("card_bills", "digits")
    op.drop_column("card_bills", "issuer")


def downgrade() -> None:
    op.add_column("card_bills", sa.Column("issuer", sa.String(length=40), nullable=True))
    op.add_column("card_bills", sa.Column("digits", sa.String(length=4), nullable=True))
    op.execute(
        "UPDATE card_bills SET issuer = regexp_replace(statement_key, ' [0-9]+$', ''),"
        " digits = substring(statement_key from '[0-9]+$')"
        " FROM accounts WHERE card_bills.account_id = accounts.id"
    )
    op.alter_column("card_bills", "issuer", nullable=False)
    op.alter_column("card_bills", "digits", nullable=False)
    op.drop_column("accounts", "statement_key")
