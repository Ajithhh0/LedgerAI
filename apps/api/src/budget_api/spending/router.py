from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from budget_api.auth.deps import CurrentUser
from budget_api.core.clock import today_in
from budget_api.core.db import Db
from budget_api.core.errors import errors
from budget_api.spending import service
from budget_api.spending.schemas import PlaceNameIn, PlaceNameOut, SpendingOut

router = APIRouter(tags=["spending"], responses=errors(401))


@router.get("/spending")
def get_spending(
    user: CurrentUser,
    db: Db,
    month: Annotated[str | None, Query(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")] = None,
    category_id: UUID | None = None,
) -> SpendingOut:
    """Where a month's money went, for charts. By default the current month."""
    day = date.fromisoformat(f"{month}-01") if month else today_in(user.timezone)
    return service.get_spending(db, user, day, category_id)


@router.get("/place-names")
def list_place_names(user: CurrentUser, db: Db) -> list[PlaceNameOut]:
    return service.list_place_names(db, user)


@router.put("/place-names", status_code=204)
def name_place(data: PlaceNameIn, user: CurrentUser, db: Db) -> None:
    """Give the shop behind a statement's code a name of the user's own."""
    service.name_place(db, user, data)
