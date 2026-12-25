from datetime import date
from typing import Annotated

from fastapi import APIRouter
from pydantic import Base64Bytes, BaseModel, Field

from budget_api.auth.deps import CurrentUser
from budget_api.bills.parse import parse_bill
from budget_api.bills.text import read_words
from budget_api.core.clock import today_in
from budget_api.core.errors import AppError, errors
from budget_api.ledger.schemas import minor_unit

router = APIRouter(tags=["bills"], responses=errors(401))

MAX_PHOTO = 10 * 1024 * 1024


class ScanIn(BaseModel):
    photo: Annotated[Base64Bytes, Field(max_length=MAX_PHOTO)] = Field(
        description="A JPEG or PNG, base64"
    )


class BillItemOut(BaseModel):
    name: str
    amount: int


class ScanOut(BaseModel):
    shop: str
    billed_on: date | None
    items: list[BillItemOut]
    total: int | None
    adds_up: bool = Field(description="The items and charges read come to the printed total")


@router.post("/bills/scan")
def scan_bill(data: ScanIn, user: CurrentUser) -> ScanOut:
    """Read a photo of a bill. Saves nothing, the photo included."""
    words = read_words(data.photo)
    bill = parse_bill(words, today_in(user.timezone), minor_unit(user.currency))
    if not bill.items and bill.total is None:
        raise AppError(
            422, "no_prices", "No prices found. Fill the frame with the bill and try again."
        )
    return ScanOut(
        shop=bill.shop,
        billed_on=bill.billed_on,
        items=[BillItemOut(name=item.name, amount=item.amount) for item in bill.items],
        total=bill.total,
        adds_up=bill.adds_up,
    )
