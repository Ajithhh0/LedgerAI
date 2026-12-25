"""A first guess at what a statement line was for. The user confirms or changes it."""

import re

from budget_api.statements.parsers.base import LineKind

# The first match wins, so narrower names come before the broad ones they contain.
KEYWORDS: tuple[tuple[str, str], ...] = (
    ("groceries", r"instamart|blinkit|zepto|bigbasket|dmart|supermarket|grocer\w*|hypermarket"),
    ("tea_snacks", r"tea|chai|chaayos|coffee|cafe|bakery|bakers|sweets"),
    (
        "takeout",
        r"swiggy|zomato|restaurants?|bhavan|bhawan|hotel|kitchen|biryani|dominos|pizza"
        r"|mcdonalds?|kfc|burger|foods?|eatery|dhaba",
    ),
    ("fuel", r"fuels?|petrol\w*|petroleum|hpcl|bpcl|iocl|indian oil|filling station"),
    ("transport", r"uber|ola|rapido|metro|irctc|redbus|ksrtc|fastag|parking|toll"),
    ("travel", r"makemytrip|goibibo|cleartrip|indigo|air india|airbnb|oyo|airlines?"),
    ("bills", r"airtel|jio|vodafone|bsnl|kseb|electricity|broadband|insurance|recharge"),
    ("entertainment", r"netflix|spotify|hotstar|bookmyshow|prime video|youtube|pvr|inox|steam"),
    ("health", r"pharmacy|medicals?|apollo|hospital|clinic|medplus|pharmeasy|1mg|labs?|gym"),
    ("education", r"udemy|coursera|school|college|university|books?"),
    ("shopping", r"amazon|flipkart|myntra|ajio|croma|meesho|nykaa|decathlon|ikea|lifestyle"),
)
PATTERNS = [(key, re.compile(rf"\b(?:{words})\b", re.IGNORECASE)) for key, words in KEYWORDS]


def guess(description: str, kind: LineKind) -> str | None:
    """The key of a likely category, or None when the name says nothing."""
    if kind == LineKind.PAYMENT:
        return None
    if kind == LineKind.CREDIT:
        return "interest"  # "Interest & cashback"
    if kind == LineKind.FEE:
        return "emi" if re.search(r"\bEMI\b", description, re.IGNORECASE) else "other_expense"
    return next((key for key, pattern in PATTERNS if pattern.search(description)), None)
