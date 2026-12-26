from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from budget_api.auth.deps import CurrentUser
from budget_api.core.db import Db
from budget_api.core.errors import errors
from budget_api.ledger import service
from budget_api.ledger.schemas import (
    AccountIn,
    AccountOut,
    AccountUpdate,
    BalanceIn,
    CategoryOut,
    MonthSummary,
    PersonIn,
    PersonOut,
    PersonUpdate,
    ReversalIn,
    TransactionIn,
    TransactionOut,
    TransactionPage,
)

router = APIRouter(tags=["ledger"], responses=errors(401))


@router.get("/accounts")
def list_accounts(user: CurrentUser, db: Db) -> list[AccountOut]:
    return service.list_accounts(db, user)


@router.post("/accounts", responses=errors(409))
def create_account(data: AccountIn, user: CurrentUser, db: Db) -> AccountOut:
    return service.create_account(db, user, data)


@router.patch("/accounts/{account_id}", responses=errors(404, 409))
def update_account(account_id: UUID, data: AccountUpdate, user: CurrentUser, db: Db) -> AccountOut:
    return service.update_account(db, user, account_id, data)


@router.post("/accounts/{account_id}/correct-balance", responses=errors(404, 409))
def correct_balance(account_id: UUID, data: BalanceIn, user: CurrentUser, db: Db) -> AccountOut:
    return service.correct_balance(db, user, account_id, data)


@router.get("/people")
def list_people(user: CurrentUser, db: Db) -> list[PersonOut]:
    """People costs are shared with, and what is owed either way."""
    return service.list_people(db, user)


@router.post("/people", responses=errors(409))
def create_person(data: PersonIn, user: CurrentUser, db: Db) -> PersonOut:
    return service.create_person(db, user, data)


@router.patch("/people/{person_id}", responses=errors(404, 409))
def update_person(person_id: UUID, data: PersonUpdate, user: CurrentUser, db: Db) -> PersonOut:
    return service.update_person(db, user, person_id, data)


@router.get("/categories")
def list_categories(user: CurrentUser, db: Db) -> list[CategoryOut]:
    return [CategoryOut.model_validate(c) for c in service.list_categories(db, user)]


@router.get("/transactions", responses=errors(404))
def list_transactions(
    user: CurrentUser,
    db: Db,
    cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    person_id: UUID | None = None,
) -> TransactionPage:
    return service.list_transactions(db, user, cursor=cursor, limit=limit, person_id=person_id)


@router.post("/transactions", responses=errors(409))
def create_transaction(data: TransactionIn, user: CurrentUser, db: Db) -> TransactionOut:
    return service.record(db, user, data)


@router.post("/transactions/{transaction_id}/replace", responses=errors(404, 409))
def replace_transaction(
    transaction_id: UUID, data: TransactionIn, user: CurrentUser, db: Db
) -> TransactionOut:
    return service.replace(db, user, transaction_id, data)


@router.post("/transactions/{transaction_id}/reverse", status_code=204, responses=errors(404, 409))
def reverse_transaction(transaction_id: UUID, data: ReversalIn, user: CurrentUser, db: Db) -> None:
    service.reverse(db, user, transaction_id, data.id)


@router.get("/summary")
def get_month_summary(
    user: CurrentUser,
    db: Db,
    month: Annotated[str | None, Query(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")] = None,
) -> MonthSummary:
    """Income and spending for a month, by default the current one where the user lives."""
    day = date.fromisoformat(f"{month}-01") if month else service.today_for(user)
    return service.month_summary(db, user, day)
