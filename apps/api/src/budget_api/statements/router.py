from uuid import UUID

from fastapi import APIRouter

from budget_api.auth.deps import CurrentUser
from budget_api.core.db import Db
from budget_api.core.errors import errors
from budget_api.statements import service
from budget_api.statements.schemas import (
    CardLoanOut,
    CardLoanUpdate,
    ImportIn,
    ImportOut,
    PreviewIn,
    PreviewOut,
)

router = APIRouter(tags=["statements"], responses=errors(401, 404))


@router.post("/statements/preview")
def preview_statement(data: PreviewIn, user: CurrentUser, db: Db) -> PreviewOut:
    """Read a statement and suggest categories. Saves nothing."""
    return service.preview(db, user, data)


@router.post("/statements/import", responses=errors(409))
def import_statement(data: ImportIn, user: CurrentUser, db: Db) -> ImportOut:
    """Add the chosen lines. Lines imported before are left as they are."""
    return service.import_statement(db, user, data)


@router.get("/card-loans")
def list_card_loans(user: CurrentUser, db: Db) -> list[CardLoanOut]:
    """EMIs on cards, read from statements. Each card's bill already includes them."""
    return service.list_loans(db, user)


@router.put("/card-loans/{loan_id}")
def rename_card_loan(loan_id: UUID, data: CardLoanUpdate, user: CurrentUser, db: Db) -> CardLoanOut:
    return service.rename_loan(db, user, loan_id, data)
