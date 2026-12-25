from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Base64Bytes, BaseModel, Field, SecretStr

from budget_api.ledger.schemas import Name
from budget_api.statements.parsers.base import LineKind

MAX_FILE = 5 * 1024 * 1024


class StatementFile(BaseModel):
    file: Annotated[Base64Bytes, Field(max_length=MAX_FILE)] = Field(description="The PDF, base64")
    password: Annotated[SecretStr, Field(max_length=100)] = SecretStr("")


class PreviewIn(StatementFile):
    account_id: UUID | None = Field(
        default=None, description="Compare with this card. Left out, the one used last time."
    )


class LineOut(BaseModel):
    index: int
    occurred_on: date
    description: str
    amount: int
    kind: LineKind
    category_id: UUID | None = Field(description="A suggestion. None when the user must choose.")
    status: Literal["new", "imported", "entered"] = Field(
        description="'entered' means it looks like something already added by hand"
    )


class PreviewOut(BaseModel):
    issuer: str
    digits: str
    statement_on: date
    due_on: date
    total_due: int
    closing: int
    account_id: UUID | None
    lines: list[LineOut]


class LineIn(BaseModel):
    index: Annotated[int, Field(ge=0)]
    category_id: UUID | None = None
    from_account_id: UUID | None = Field(default=None, description="For payments of the bill")


class ImportIn(StatementFile):
    account_id: UUID
    new_account_name: Name | None = Field(
        default=None, description="Set to create the card, with account_id as its id"
    )
    lines: Annotated[list[LineIn], Field(max_length=2000)]


class ImportOut(BaseModel):
    added: int
