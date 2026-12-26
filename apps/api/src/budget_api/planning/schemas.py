from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, model_validator

from budget_api.ledger.schemas import LIMIT, Amount, Name, Note, TransactionOut
from budget_api.planning.models import CommitmentKind, MoveSource
from budget_api.planning.schedule import emi_covers_interest

NotNegative = Annotated[int, Field(ge=0, le=LIMIT, description="Minor units, e.g. paise")]


class CommitmentDetails(BaseModel):
    name: Name
    amount: Amount
    first_due_on: date = Field(description="The next due date, from which later ones follow")
    every_months: Literal[1, 2, 3, 6, 12] = 1
    account_id: UUID
    category_id: UUID
    installments: Annotated[int, Field(ge=1, le=600)] | None = Field(
        default=None, description="For EMIs: how many are left, counting the first due date"
    )
    principal: Amount | None = Field(default=None, description="For EMIs: still owed today")
    annual_rate_bp: Annotated[int, Field(ge=0, le=10_000)] | None = Field(
        default=None, description="For EMIs: yearly interest in hundredths of a percent"
    )

    @model_validator(mode="after")
    def check_loan(self) -> "CommitmentDetails":
        if (self.principal is None) != (self.annual_rate_bp is None):
            raise ValueError("Give both the amount owed and the interest rate, or neither")
        if self.principal is not None and self.annual_rate_bp is not None:
            if self.installments is None:
                raise ValueError("Loan details need the number of installments")
            if not emi_covers_interest(self.principal, self.annual_rate_bp, self.amount):
                raise ValueError("The EMI does not cover the interest")
        return self


class CommitmentIn(CommitmentDetails):
    id: UUID
    kind: CommitmentKind

    @model_validator(mode="after")
    def check_kind(self) -> "CommitmentIn":
        if (self.kind == CommitmentKind.EMI) != (self.installments is not None):
            raise ValueError("EMIs, and only EMIs, have installments")
        return self


class ArchivedIn(BaseModel):
    archived: bool


class LoanOut(BaseModel):
    outstanding: int
    interest_left: int
    next_interest: int
    next_principal: int


class CommitmentOut(BaseModel):
    id: UUID
    kind: CommitmentKind
    name: str
    amount: int
    first_due_on: date
    every_months: Literal[1, 2, 3, 6, 12]
    account_id: UUID
    category_id: UUID
    installments: int | None
    principal: int | None
    annual_rate_bp: int | None
    archived: bool
    next_due_on: date | None = Field(description="Earliest unpaid. None once all are paid.")
    installments_left: int | None
    ends_on: date | None
    loan: LoanOut | None


class SkipIn(BaseModel):
    due_on: date


class DueOut(BaseModel):
    commitment_id: UUID
    kind: CommitmentKind
    name: str
    amount: int
    due_on: date
    account_id: UUID
    category_id: UUID
    overdue: bool
    reserved: bool = Field(description="Already held back from what is safe to spend")


class LimitIn(BaseModel):
    id: UUID = Field(description="Identifies this change, so a retry is safe")
    amount: Amount | None = Field(description="Null asks to remove the limit")
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""


class PendingLimit(BaseModel):
    amount: int | None
    reason: str
    effective_at: datetime


class LimitOut(BaseModel):
    category_id: UUID
    amount: int
    spent: int
    level: Literal["ok", "watch", "warning", "over"]
    per_day: int = Field(description="What is left, shared over the rest of the month")
    pending: PendingLimit | None


class SettingsIn(BaseModel):
    buffer: NotNegative
    round_up_to: NotNegative


class AllowanceOut(BaseModel):
    until: date = Field(description="The day the money has to last until")
    payday_name: str | None = Field(description="None when no income is set up")
    payday_late: bool
    days: int
    held: int
    card_dues: int = Field(description="Owed on cards, less installments of later bills")
    card_later: int = Field(description="EMI installments on cards that later bills will ask for")
    people_dues: int = Field(description="Owed to people who paid for the user")
    bills: int
    piggy_saved: int
    piggy_planned: int
    buffer: int
    free: int = Field(description="Left after everything is held back. Negative when short.")
    daily: int
    spent_today: int
    left_today: int = Field(description="Negative when today's share is overspent")


class CardBillOut(BaseModel):
    account_id: UUID
    name: str
    left: int = Field(description="Still to pay of the last statement's total")
    minimum_left: int
    due_on: date
    overdue: bool
    statement_on: date
    total_due: int
    minimum_due: int
    later: int = Field(description="Owed on EMIs that later bills will ask for")
    typed: bool = Field(description="Entered by hand, so it can be changed")


class BudgetOut(BaseModel):
    today: date
    allowance: AllowanceOut
    dues: list[DueOut]
    card_bills: list[CardBillOut] = Field(description="Unpaid ones, soonest first")
    limits: list[LimitOut]
    round_up_to: int


class StreakDay(BaseModel):
    day: date
    state: Literal["clean", "takeout", "so_far", "no_data"] = Field(
        description="so_far: today, with none yet. no_data: before the first entry."
    )
    entries: list[TransactionOut] = Field(description="The takeout bought that day")


class StreakOut(BaseModel):
    current: int
    best: int
    last_takeout_on: date | None
    days: list[StreakDay] = Field(description="The last 14 days, oldest first")


class PiggyDetails(BaseModel):
    name: Name
    target: Amount | None = None
    monthly: NotNegative = 0


class PiggyIn(PiggyDetails):
    id: UUID


class PiggyOut(BaseModel):
    id: UUID
    name: str
    target: int | None
    monthly: int
    archived: bool
    saved: int


class PiggyMoveIn(BaseModel):
    id: UUID = Field(description="Identifies this move, so a retry is safe")
    amount: Annotated[int, Field(ge=-LIMIT, le=LIMIT)] = Field(
        description="Minor units. Negative takes money out."
    )
    source: MoveSource = MoveSource.MANUAL
    note: Note = ""

    @model_validator(mode="after")
    def check_move(self) -> "PiggyMoveIn":
        if self.amount == 0:
            raise ValueError("The amount can't be zero")
        if self.amount < 0 and self.source != MoveSource.MANUAL:
            raise ValueError("Only money put in has a source")
        return self


class PiggyBanksOut(BaseModel):
    items: list[PiggyOut]
    round_ups: int = Field(description="This month's round-ups not yet put in a piggy bank")


class RangeOut(BaseModel):
    low: int
    likely: int
    high: int


class OneOffOut(BaseModel):
    occurred_on: date
    note: str
    amount: int


class ForecastMonthOut(BaseModel):
    """From one payday up to the next."""

    starts_on: date
    until: date
    days: int
    income: int = Field(description="Planned income only")
    fixed: int = Field(description="Bills, EMIs and EMIs on cards")
    left: RangeOut | None = Field(description="Of this month's income. Negative when short.")


class ForecastOut(BaseModel):
    until: date
    payday_name: str | None
    days: int
    before_everyday: int = Field(
        description="What would be left at payday with everything owed paid and nothing else spent"
    )
    at_payday: RangeOut | None = Field(description="Just before the salary. Negative when short.")
    weeks: int = Field(description="Full weeks of spending on record, at most twelve")
    weeks_needed: int
    a_day: RangeOut | None = Field(description="Everyday spending. None until enough weeks.")
    one_offs: list[OneOffOut] = Field(description="Unusually large payments, left out of `a_day`")
    months: list[ForecastMonthOut] = Field(description="Empty without a payday")
