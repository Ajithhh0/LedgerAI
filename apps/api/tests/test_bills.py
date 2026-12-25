import sys
from base64 import b64encode
from datetime import date

import pytest
from book import TODAY, Book, days
from sample_bill import ROWS, draw_bill

from budget_api.bills.parse import Item, parse_bill
from budget_api.bills.text import Word

ON = date(2026, 12, 25)


def words(*rows: str, tilt: float = 0.0) -> list[Word]:
    """Lay rows out as printed: a | separates columns."""
    found = []
    for number, row in enumerate(rows):
        for column, text in enumerate(row.split("|")):
            left, top = column * 300.0, number * 40.0 + column * 300.0 * tilt
            found.append(Word(text, left, left + 200, top, top + 24, tilt))
    return found


def test_a_restaurant_bill() -> None:
    printed = ["|".join(filter(None, row)) for row in ROWS]
    printed[4] = "Date: 20/12/2026"
    for tilt in (0.0, 0.03, -0.03):
        bill = parse_bill(words(*printed, tilt=tilt), ON, 100)
        assert (bill.shop, bill.billed_on) == ("SAMPLE KITCHEN", date(2026, 12, 20))
        assert bill.items == [
            Item("Paneer Tikka", 280_00),
            Item("Butter Naan", 180_00),
            Item("Veg Biryani", 440_00),
            Item("Lime Soda", 100_00),
        ]
        assert (bill.total, bill.adds_up) == (1_050_00, True)


def test_other_ways_bills_are_printed() -> None:
    bill = parse_bill(
        words(
            "Corner Cafe",
            "Ph: 9000000000",
            "Order 20 Dec 2026",
            "1. Masala Dosa 2 x|₹ 160.00",
            "Filter Coffee with",
            "extra milk",
            "|90.00",
            "Total Qty: 3",
            "Item Total|250.00",
            "Discount 10%|25.00",
            "Delivery charge|30.00",
            "Round off|0.40",
            "Net Payable|Rs. 254.60",
            "UPI|254.60",
        ),
        ON,
        100,
    )
    assert bill.items == [Item("Masala Dosa", 160_00), Item("extra milk", 90_00)]
    assert (bill.total, bill.adds_up) == (254_60, True)
    assert bill.billed_on == date(2026, 12, 20)


def test_a_misread_price_is_noticed() -> None:
    rows = ("Cafe", "Tea|20.0\u0105\u0142", "Vada|35.00", "Total|65.00")
    assert parse_bill(words(*rows), ON, 100).items[0] == Item("Tea", 20_00)
    assert not parse_bill(words(*rows), ON, 100).adds_up
    assert parse_bill([], ON, 100).total is None
    assert parse_bill(words("Cafe", "Date 01/01/2019"), ON, 100).billed_on is None


@pytest.mark.skipif(sys.platform != "darwin", reason="scanning uses macOS")
def test_scanning_a_photo(book: Book) -> None:
    response = book.post("/bills/scan", {"photo": b64encode(draw_bill(TODAY - days(2))).decode()})
    assert response.status_code == 200, response.text
    bill = response.json()
    assert (bill["shop"], bill["total"], bill["adds_up"]) == ("SAMPLE KITCHEN", 1_050_00, True)
    assert bill["billed_on"] == str(TODAY - days(2))
    assert [item["amount"] for item in bill["items"]] == [280_00, 180_00, 440_00, 100_00]
    refused = book.post("/bills/scan", {"photo": b64encode(b"not a photo").decode()})
    assert (refused.status_code, refused.json()["code"]) == (422, "not_a_photo")


@pytest.fixture
def book() -> Book:
    return Book()
