from sqlalchemy import ColumnElement, and_, select
from sqlalchemy.orm import aliased

from budget_api.ledger.models import Transaction, TransactionKind


def is_live() -> ColumnElement[bool]:
    """Entries that still stand: not cancelled, and not the reversals that cancel others."""
    reversal = aliased(Transaction)
    return and_(
        Transaction.kind != TransactionKind.REVERSAL,
        ~select(reversal.id).where(reversal.reverses_id == Transaction.id).exists(),
    )
