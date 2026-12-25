from datetime import date
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from budget_api.ledger.schemas import Name, TransactionOut


class CategorySpending(BaseModel):
    category_id: UUID
    spent: int = Field(description="Less what was paid back, so it can be below zero")


class DaySpending(BaseModel):
    day: date
    spent: int


class Place(BaseModel):
    note: str = Field(description="The name on the entries")
    spent: int
    times: int


class MonthSpending(BaseModel):
    month: str
    spent: int


class SpendingOut(BaseModel):
    month: str
    since: date | None = Field(description="The first entry's day. Nothing is known before it.")
    spent: int = Field(description="Less what was paid back")
    previous: int | None = Field(
        description="Spent by the same day of the month before. None when that isn't known."
    )
    by_category: list[CategorySpending]
    days: list[DaySpending] = Field(
        description="Every day so far. Unless a category is asked for, leaves out fixed costs."
    )
    places: list[Place] = Field(description="The largest, over the same entries as `days`")
    paid_back: list[TransactionOut] = Field(
        description="What put a category below zero, which is usually a wrong category"
    )
    months: list[MonthSpending] = Field(description="Up to six, oldest first")


class PlaceNameIn(BaseModel):
    note: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    name: Name


class PlaceNameOut(BaseModel):
    note: str
    name: str
