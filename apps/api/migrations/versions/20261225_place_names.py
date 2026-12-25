"""The user's own names for shops"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "ee81d3873a82"
down_revision: str | None = "5b1c0f7e2a94"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "place_names",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("note", sa.String(length=200), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_place_names_user_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("user_id", "note", name=op.f("pk_place_names")),
    )


def downgrade() -> None:
    op.drop_table("place_names")
