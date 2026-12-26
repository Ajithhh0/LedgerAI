from datetime import date
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from budget_api.auth.schemas import Currency
from budget_api.ledger.models import TransactionKind

# Far above any real amount, and safely exact as a JavaScript number.
LIMIT = 10**13
Amount = Annotated[int, Field(gt=0, le=LIMIT, description="Minor units, e.g. paise")]
Balance = Annotated[int, Field(ge=-LIMIT, le=LIMIT, description="Minor units, e.g. paise")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


def minor_unit(currency: str) -> int:
    """How many minor units make one whole: 100 paise to a rupee, but yen have none."""
    return {"JPY": 1, "KWD": 1000, "BHD": 1000, "OMR": 1000}.get(currency, 100)


class MoneyKind(StrEnum):
    BANK = "bank"
    CASH = "cash"
    CARD = "card"


class AccountIn(BaseModel):
    id: UUID
    kind: MoneyKind
    name: Name
    balance: Balance = Field(description="Balance now. Negative when owed, as on a card.")


class AccountUpdate(BaseModel):
    """Fields left out stay as they are."""

    name: Name | None = None
    kind: MoneyKind | None = Field(default=None, description="Leaves the balance as it is")
    archived: bool | None = None


class BalanceIn(BaseModel):
    id: UUID = Field(description="Identifies this correction, so a retry is safe")
    balance: Balance


class AccountOut(BaseModel):
    id: UUID
    kind: MoneyKind
    name: str
    archived: bool
    balance: int = Field(description="Minor units. Negative when owed.")


class PersonIn(BaseModel):
    id: UUID
    name: Name
    balance: Balance = Field(default=0, description="Above zero when they already owe you")


class PersonUpdate(BaseModel):
    """Fields left out stay as they are."""

    name: Name | None = None
    archived: bool | None = None


class PersonOut(BaseModel):
    id: UUID
    name: str
    archived: bool
    balance: int = Field(description="Above zero they owe you, below it you owe them")


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: Literal["expense", "income"]
    name: str
    key: str | None


class Share(BaseModel):
    person_id: UUID
    amount: Amount


class TransactionIn(BaseModel):
    id: UUID = Field(description="Chosen by the client, so a retry cannot create a duplicate")
    kind: Literal["expense", "income", "transfer"]
    amount: Amount
    occurred_on: date
    note: Note = ""
    account_id: UUID = Field(
        description="Paid from, or received into for income. A person, when they paid for you."
    )
    category_id: UUID | None = Field(default=None, description="For expense and income")
    to_account_id: UUID | None = Field(
        default=None, description="For transfers. A person, when settling up or lending."
    )
    shares: list[Share] = Field(
        default=[],
        max_length=50,
        description="Parts of an expense others owe you for. The rest is your own spending.",
    )

    commitment_id: UUID | None = Field(default=None, description="The bill or income it settles")
    due_on: date | None = Field(default=None, description="Which due date of it")

    @model_validator(mode="after")
    def check_shape(self) -> "TransactionIn":
        if (self.commitment_id is None) != (self.due_on is None):
            raise ValueError("commitment_id and due_on go together")
        if self.shares:
            if self.kind != "expense":
                raise ValueError("Only an expense can be shared")
            if len({share.person_id for share in self.shares}) < len(self.shares):
                raise ValueError("Each person has one share")
            if sum(share.amount for share in self.shares) > self.amount:
                raise ValueError("The shares are more than what was paid")
        if self.kind == "transfer":
            if self.to_account_id is None or self.category_id is not None:
                raise ValueError("A transfer needs to_account_id and no category_id")
            if self.to_account_id == self.account_id:
                raise ValueError("A transfer needs two different accounts")
        elif self.category_id is None or self.to_account_id is not None:
            raise ValueError("This needs category_id and no to_account_id")
        return self


class ReversalIn(BaseModel):
    id: UUID


class TransactionOut(BaseModel):
    id: UUID
    kind: TransactionKind
    amount: int = Field(
        description="Minor units. Positive, except for corrections that lower a balance."
    )
    currency: Currency
    occurred_on: date
    note: str
    account_id: UUID
    category_id: UUID | None
    to_account_id: UUID | None
    shares: list[Share] = Field(description="What others owe of `amount`")
    commitment_id: UUID | None
    due_on: date | None


class TransactionPage(BaseModel):
    items: list[TransactionOut]
    next_cursor: UUID | None


class CategoryTotal(BaseModel):
    category_id: UUID
    amount: int


class MonthSummary(BaseModel):
    month: str
    income: int
    spent: int
    by_category: list[CategoryTotal]
