"""A first guess at what a statement line was for. The user confirms or changes it."""

import re

from budget_api.statements.parsers.base import Line, LineKind

# Names say more than shop types, so they are tried first. The first match wins, so narrower
# names come before the broad ones they contain.
NAMES: tuple[tuple[str, str], ...] = (
    ("groceries", "instamart blinkit zepto bigbasket dmart supermarket grocer hypermarket"),
    ("tea_snacks", "tea chai chaayos coffee cafe bakery bakers sweets"),
    (
        "takeout",
        "swiggy zomato restaurant bhavan bhawan hotel kitchen biryani dominos pizza mcdonald"
        " kfc burger food foods eatery dhaba khana",
    ),
    ("fuel", "fuel fuels petrol hpcl bpcl iocl"),
    ("transport", "uber ola rapido metro irctc redbus ksrtc fastag parking toll autopark"),
    ("travel", "makemytrip goibibo cleartrip indigo airindia airbnb oyo airline ixigo"),
    ("bills", "airtel jio vodafone bsnl kseb electricity broadband insurance recharge"),
    (
        "entertainment",
        "netflix spotify hotstar bookmyshow primevideo youtube pvr inox steam entertainment",
    ),
    ("health", "pharmacy medical medicals apollo hospital clinic medplus pharmeasy 1mg lab gym"),
    ("education", "udemy coursera school college university book books"),
    (
        "shopping",
        "amazon flipkart myntra ajio croma meesho nykaa decathlon ikea lifestyle zudio infiniti",
    ),
)
# Shop types (merchant category codes) printed with UPI payments.
SHOP_TYPES: tuple[tuple[str, str], ...] = (
    ("groceries", "5411 5422 5451 5499"),
    ("tea_snacks", "5441 5462"),
    ("eating", "5811 5812 5814"),
    ("fuel", "5172 5541 5542"),
    ("transport", "4111 4121 4131 4784 4789 7523"),
    ("travel", "4511 4722 7011"),
    ("bills", "4814 4899 4900 5960 6300"),
    ("entertainment", "5815 5816 5817 5818 7832 7841 7922 7994"),
    ("health", "5122 5912 7298 8011 8021 8062 8071 8099"),
    ("education", "5942 5943 8211 8220 8241 8299"),
    ("shopping", "5262 5310 5311 5399 5651 5661 5691 5699 5732 5944 5977 5999"),
)
# A plate or cup under this is a snack, not a meal out. In paise.
SNACK = 50_00


def _pattern(words: str) -> re.Pattern[str]:
    # Payment addresses run words together, so long names count anywhere. Short ones must
    # stand alone, or "tea" would match "steak".
    parts = [word if len(word) >= 5 else rf"\b{word}\b" for word in words.split()]
    return re.compile("|".join(parts), re.IGNORECASE)


BY_NAME = [(key, _pattern(words)) for key, words in NAMES]
BY_SHOP_TYPE = {code: key for key, codes in SHOP_TYPES for code in codes.split()}


def guess(line: Line, typical: int | None = None) -> str | None:
    """The key of a likely category, or None when nothing gives it away.

    `typical` is the usual amount paid to the same name, so one shop gets one answer.
    """
    name = line.description
    if line.kind == LineKind.CREDIT:
        return "interest" if re.search("interest|cashback|waiver", name, re.IGNORECASE) else None
    if line.kind == LineKind.FEE:
        return "emi" if re.search(r"\bEMI\b", name, re.IGNORECASE) else "other_expense"
    if line.kind == LineKind.PAYMENT:
        return None
    found = next((key for key, pattern in BY_NAME if pattern.search(name)), None)
    found = found or BY_SHOP_TYPE.get(line.shop_type)
    if found == "eating":
        return "tea_snacks" if (typical or line.amount) < SNACK else "takeout"
    return found
