"""People to share costs with"""

from collections.abc import Sequence

from alembic import op

revision: str = "5b1c0f7e2a94"
down_revision: str | None = "364e82ff979b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KINDS = "'bank', 'cash', 'card', 'expense', 'income', 'equity'"


def _allow(kinds: str) -> None:
    op.drop_constraint(op.f("ck_accounts_kind"), "accounts", type_="check")
    op.create_check_constraint(op.f("ck_accounts_kind"), "accounts", f"kind IN ({kinds})")


def upgrade() -> None:
    _allow(f"{KINDS}, 'person'")


def downgrade() -> None:
    _allow(KINDS)  # refuses while anyone is still recorded
