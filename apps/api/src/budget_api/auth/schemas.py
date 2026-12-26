from enum import StrEnum
from typing import Annotated
from uuid import UUID
from zoneinfo import available_timezones

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
)


class Currency(StrEnum):
    """Currencies offered in the app. The web app reads its list from here."""

    INR = "INR"
    USD = "USD"
    EUR = "EUR"
    GBP = "GBP"
    AED = "AED"
    SAR = "SAR"
    QAR = "QAR"
    OMR = "OMR"
    KWD = "KWD"
    BHD = "BHD"
    SGD = "SGD"
    MYR = "MYR"
    AUD = "AUD"
    NZD = "NZD"
    CAD = "CAD"
    CHF = "CHF"
    JPY = "JPY"
    LKR = "LKR"
    NPR = "NPR"
    BDT = "BDT"


PASSWORD_MIN = 10
PASSWORD_MAX = 200
TIMEZONES = frozenset(available_timezones())


def _timezone(value: str) -> str:
    if value not in TIMEZONES:
        raise ValueError("Unknown timezone")
    return value


Email = Annotated[EmailStr, AfterValidator(str.lower)]
Timezone = Annotated[str, AfterValidator(_timezone)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class RegisterIn(BaseModel):
    email: Email
    password: SecretStr = Field(min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)
    display_name: DisplayName
    currency: Currency = Currency.INR
    timezone: Timezone = "Asia/Kolkata"


class LoginIn(BaseModel):
    email: Email
    password: SecretStr = Field(max_length=PASSWORD_MAX)


class ProfileUpdate(BaseModel):
    """Fields left out stay as they are."""

    display_name: DisplayName | None = None
    currency: Currency | None = None
    timezone: Timezone | None = None
    ai_on: bool | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    display_name: str
    currency: Currency
    timezone: str
    ai_on: bool = Field(description="Whether the user wants help from the AI")
