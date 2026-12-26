"""Card bills typed by hand"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7c4e19d2ab60"
down_revision: str | None = "ee81d3873a82"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "card_bills",
        sa.Column("typed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )


def downgrade() -> None:
    op.execute("DELETE FROM card_bills WHERE typed")
    op.drop_column("card_bills", "typed")
