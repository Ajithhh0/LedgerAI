from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo


def now() -> datetime:
    return datetime.now(UTC)


def today_in(timezone: str) -> date:
    """The date where the user is, which is what every budget rule goes by."""
    return now().astimezone(ZoneInfo(timezone)).date()
