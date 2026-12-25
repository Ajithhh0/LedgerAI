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
        default=None, description="Compare with this account. Left out, the likeliest one."
    )
    new_account: bool = Field(default=False, description="Compare with none of them")


class SettlesOut(BaseModel):
    commitment_id: UUID
    due_on: date
    name: str


class LineOut(BaseModel):
    index: int
    occurred_on: date
    description: str
    amount: int
    kind: LineKind
    money_in: bool
    category_id: UUID | None = Field(description="A suggestion")
    other_account_id: UUID | None = Field(
        description="Suggested when it looks like money moved between the user's own accounts"
    )
    settles: SettlesOut | None = Field(description="A planned bill or income this looks like")
    status: Literal["new", "imported", "entered"] = Field(
        description="'entered' means it looks like something already added by hand"
    )


class BillOut(BaseModel):
    due_on: date
    total_due: int
    later: int = Field(description="EMI installments that later bills will ask for")
    loans: int = Field(description="How many EMIs could be read")


class CardLoanOut(BaseModel):
    id: UUID
    account_id: UUID
    name: str | None = Field(description="The user's own name for it")
    booked_on: date
    months: int
    left: int = Field(description="Installments still to be billed")
    monthly: int
    outstanding: int = Field(description="Principal left, not counting future interest")
    last_bill_on: date


class CardLoanUpdate(BaseModel):
    name: Name


class PreviewOut(BaseModel):
    account_kind: Literal["bank", "card"]
    issuer: str
    digits: str
    statement_on: date
    closing: int = Field(description="The account's balance, so negative when owed")
    bill: BillOut | None = Field(description="For cards")
    account_id: UUID | None
    lines: list[LineOut]


class LineIn(BaseModel):
    """One line to import, with either a category or another of the user's accounts."""

    index: Annotated[int, Field(ge=0)]
    category_id: UUID | None = None
    other_account_id: UUID | None = None
    commitment_id: UUID | None = None
    due_on: date | None = None


class ImportIn(StatementFile):
    account_id: UUID
    new_account_name: Name | None = Field(
        default=None, description="Set to create the account, with account_id as its id"
    )
    lines: Annotated[list[LineIn], Field(max_length=5000)]


class ImportOut(BaseModel):
    added: int
