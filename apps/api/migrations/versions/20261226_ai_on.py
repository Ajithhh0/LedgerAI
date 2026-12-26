"""Whether the user wants help from the AI"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c61f0a8d3b27"
down_revision: str | None = "a93d50c1e7f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("ai_on", sa.Boolean(), server_default=sa.false(), nullable=False)
    )


def downgrade() -> None:
    op.drop_column("users", "ai_on")
