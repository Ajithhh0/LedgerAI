from datetime import date

from fastapi import APIRouter

from budget_api.assistant import model
from budget_api.assistant.review import review
from budget_api.assistant.schemas import AssistantOut, ReviewIn, ReviewOut, ShopOut, ShopsIn
from budget_api.assistant.shops import suggest
from budget_api.auth.deps import CurrentUser
from budget_api.auth.models import User
from budget_api.core.config import get_settings
from budget_api.core.db import Db
from budget_api.core.errors import AppError, errors

router = APIRouter(prefix="/ai", tags=["ai"], responses=errors(401))


def _check_on(user: User) -> None:
    if not user.ai_on:
        raise AppError(409, "ai_off", "AI help is turned off in Settings.")


@router.get("")
def get_assistant(user: CurrentUser) -> AssistantOut:
    """Whether the AI can be used. The app works the same without it."""
    return AssistantOut(
        status=model.status(), model=get_settings().ai_model, elsewhere=model.elsewhere()
    )


@router.post("/shops", responses=errors(409, 503))
def suggest_categories(data: ShopsIn, user: CurrentUser, db: Db) -> list[ShopOut]:
    """Categories for shops, leaving out those whose name doesn't say. Saves nothing."""
    _check_on(user)
    return suggest(db, user, data.names)


@router.post("/review", responses=errors(409, 422, 503))
def review_month(data: ReviewIn, user: CurrentUser, db: Db) -> ReviewOut:
    """What stands out in a month, with comments. Saves nothing."""
    _check_on(user)
    return review(db, user, date.fromisoformat(f"{data.month}-01"))
