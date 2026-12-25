from fastapi import APIRouter

from budget_api.auth.deps import CurrentUser
from budget_api.core.db import Db
from budget_api.core.errors import errors
from budget_api.statements import service
from budget_api.statements.schemas import ImportIn, ImportOut, PreviewIn, PreviewOut

router = APIRouter(prefix="/statements", tags=["statements"], responses=errors(401, 404))


@router.post("/preview")
def preview_statement(data: PreviewIn, user: CurrentUser, db: Db) -> PreviewOut:
    """Read a statement and suggest categories. Saves nothing."""
    return service.preview(db, user, data)


@router.post("/import", responses=errors(409))
def import_statement(data: ImportIn, user: CurrentUser, db: Db) -> ImportOut:
    """Add the chosen lines. Lines imported before are left as they are."""
    return service.import_statement(db, user, data)
