from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from budget_api.assistant.model import Status


class AssistantOut(BaseModel):
    status: Status
    model: str
    elsewhere: str | None = Field(
        description="The computer the model runs on, unless it's the one running the app"
    )


class ShopsIn(BaseModel):
    names: Annotated[
        list[Annotated[str, StringConstraints(min_length=1, max_length=200)]],
        Field(min_length=1, max_length=10),
    ]


class ShopOut(BaseModel):
    name: str
    category_id: UUID


class ReviewIn(BaseModel):
    month: Annotated[str, Field(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")]


class Fact(BaseModel):
    """Something the app worked out. Only the comment comes from the AI."""

    kind: Literal["total", "category", "place", "over"]
    amount: int = Field(description="Spent")
    category_id: UUID | None = None
    place: str | None = None
    times: int | None = None
    previous: int | None = Field(
        default=None, description="Spent by the same day of the month before, when that's known"
    )
    limit: int | None = Field(default=None, description="The budget it went over")
    comment: str | None = None


class ReviewOut(BaseModel):
    facts: list[Fact]
    tip: str | None
