from uuid import UUID

from fastapi import APIRouter

from budget_api.auth.deps import CurrentUser
from budget_api.core.db import Db
from budget_api.core.errors import errors
from budget_api.planning import budget, commitments, forecast, limits, piggy, streak
from budget_api.planning.schemas import (
    ArchivedIn,
    BudgetOut,
    CommitmentDetails,
    CommitmentIn,
    CommitmentOut,
    ForecastOut,
    LimitIn,
    PiggyBanksOut,
    PiggyDetails,
    PiggyIn,
    PiggyMoveIn,
    PiggyOut,
    SettingsIn,
    SkipIn,
    StreakOut,
)

router = APIRouter(tags=["planning"], responses=errors(401))


@router.get("/budget")
def get_budget(user: CurrentUser, db: Db) -> BudgetOut:
    return budget.get_budget(db, user)


@router.put("/budget/settings", status_code=204)
def save_budget_settings(data: SettingsIn, user: CurrentUser, db: Db) -> None:
    budget.save_settings(db, user, data)


@router.get("/forecast")
def get_forecast(user: CurrentUser, db: Db) -> ForecastOut:
    """What is likely to be left at payday and in the months after, going by past spending."""
    return forecast.get_forecast(db, user)


@router.get("/commitments")
def list_commitments(user: CurrentUser, db: Db) -> list[CommitmentOut]:
    return commitments.list_all(db, user)


@router.post("/commitments", responses=errors(409))
def create_commitment(data: CommitmentIn, user: CurrentUser, db: Db) -> CommitmentOut:
    return commitments.create(db, user, data)


@router.put("/commitments/{commitment_id}", responses=errors(404))
def update_commitment(
    commitment_id: UUID, data: CommitmentDetails, user: CurrentUser, db: Db
) -> CommitmentOut:
    return commitments.update(db, user, commitment_id, data)


@router.put("/commitments/{commitment_id}/archived", responses=errors(404))
def archive_commitment(
    commitment_id: UUID, data: ArchivedIn, user: CurrentUser, db: Db
) -> CommitmentOut:
    return commitments.set_archived(db, user, commitment_id, data.archived)


@router.post("/commitments/{commitment_id}/skip", status_code=204, responses=errors(404, 409))
def skip_commitment(commitment_id: UUID, data: SkipIn, user: CurrentUser, db: Db) -> None:
    commitments.skip(db, user, commitment_id, data.due_on)


@router.put("/limits/{category_id}", status_code=204, responses=errors(404, 409))
def change_limit(category_id: UUID, data: LimitIn, user: CurrentUser, db: Db) -> None:
    """Lowering applies at once. Raising or removing needs a reason and waits 24 hours."""
    limits.change_limit(db, user, category_id, data)


@router.delete("/limits/{category_id}/pending", status_code=204)
def cancel_limit_change(category_id: UUID, user: CurrentUser, db: Db) -> None:
    limits.cancel_pending(db, user, category_id)


@router.get("/streak")
def get_streak(user: CurrentUser, db: Db) -> StreakOut:
    return streak.get_streak(db, user)


@router.get("/piggy-banks")
def list_piggy_banks(user: CurrentUser, db: Db) -> PiggyBanksOut:
    return piggy.list_all(db, user)


@router.post("/piggy-banks", responses=errors(409))
def create_piggy_bank(data: PiggyIn, user: CurrentUser, db: Db) -> PiggyOut:
    return piggy.create(db, user, data)


@router.put("/piggy-banks/{piggy_id}", responses=errors(404))
def update_piggy_bank(piggy_id: UUID, data: PiggyDetails, user: CurrentUser, db: Db) -> PiggyOut:
    return piggy.update(db, user, piggy_id, data)


@router.post("/piggy-banks/{piggy_id}/close", status_code=204, responses=errors(404, 409))
def close_piggy_bank(piggy_id: UUID, user: CurrentUser, db: Db) -> None:
    piggy.close(db, user, piggy_id)


@router.post("/piggy-banks/{piggy_id}/moves", responses=errors(404, 409))
def move_piggy_money(piggy_id: UUID, data: PiggyMoveIn, user: CurrentUser, db: Db) -> PiggyOut:
    return piggy.move(db, user, piggy_id, data)
