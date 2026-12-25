from base64 import b64encode

import pytest
from book import TODAY, Book, days, new_id
from sample_statement import BANK_ROWS, sample_pdf


@pytest.fixture
def book() -> Book:
    return Book()


def person(book: Book, name: str, balance: int = 0) -> str:
    response = book.post("/people", {"id": new_id(), "name": name, "balance": balance})
    assert response.status_code == 200, response.text
    return str(response.json()["id"])


def owed(book: Book) -> dict[str, int]:
    return {p["name"]: p["balance"] for p in book.get("/people")}


def test_splitting_a_bill_i_paid(book: Book) -> None:
    bank = book.account("bank", 10_000_00)
    ravi, asha = person(book, "Ravi"), person(book, "Asha")
    shares = [{"person_id": ravi, "amount": 350_00}, {"person_id": asha, "amount": 350_00}]
    bill = book.entry(bank, 1_000_00, shares=shares, note="Dinner")
    for _ in range(2):  # a retry counts once
        assert book.post("/transactions", bill).status_code == 200
    # The bank lost all of it, but only my part is spending.
    assert book.balance(bank) == 9_000_00
    assert owed(book) == {"Ravi": 350_00, "Asha": 350_00}
    assert book.get("/summary")["spent"] == 300_00
    assert book.allowance()["spent_today"] == 300_00
    (entry, _) = book.items()
    assert (entry["amount"], entry["category_id"]) == (1_000_00, book.categories["takeout"])
    assert {s["person_id"]: s["amount"] for s in entry["shares"]} == {
        ravi: 350_00,
        asha: 350_00,
    }

    # Ravi pays back: no income, no spending.
    paid = book.transfer(ravi, bank, 350_00)
    assert book.post("/transactions", paid).status_code == 200
    assert owed(book) == {"Ravi": 0, "Asha": 350_00}
    assert book.balance(bank) == 9_350_00
    assert (book.get("/summary")["income"], book.get("/summary")["spent"]) == (0, 300_00)
    history = book.get(f"/transactions?person_id={ravi}")["items"]
    assert [item["id"] for item in history] == [paid["id"], bill["id"]]

    # Deleting the bill undoes every part of it.
    book.post(f"/transactions/{bill['id']}/reverse", {"id": new_id()})
    assert owed(book) == {"Ravi": -350_00, "Asha": 0}


def test_a_bill_someone_else_paid(book: Book) -> None:
    bank = book.account("bank", 10_000_00)
    ravi = person(book, "Ravi")
    before = book.allowance()
    book.spend(ravi, 400_00)
    assert (book.balance(bank), owed(book)) == (10_000_00, {"Ravi": -400_00})
    after = book.allowance()
    assert after["people_dues"] == 400_00
    assert after["free"] == before["free"] - 400_00
    assert after["daily"] == before["daily"]  # it counts as today's spending, just like cash
    assert book.get("/streak")["days"][-1]["state"] == "takeout"
    assert book.post("/transactions", book.transfer(bank, ravi, 400_00)).status_code == 200
    settled = book.allowance()
    assert (owed(book)["Ravi"], settled["people_dues"], settled["free"]) == (0, 0, after["free"])


def test_paying_only_for_others(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    ravi = person(book, "Ravi", 100_00)
    share = {"person_id": ravi, "amount": 500_00}
    assert book.post("/transactions", book.entry(bank, 500_00, shares=[share])).status_code == 200
    assert owed(book) == {"Ravi": 600_00}
    assert book.get("/summary")["spent"] == 0
    assert book.get("/streak")["current"] == 0
    assert book.items()[0]["category_id"] is None


def test_shares_are_checked(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    ravi, stranger = person(book, "Ravi"), person(Book(), "Someone else's friend")
    one = {"person_id": ravi, "amount": 60_00}
    bad = [
        book.entry(bank, 100_00, shares=[one, one]),
        book.entry(bank, 50_00, shares=[one]),
        book.entry(bank, 100_00, "salary", kind="income", shares=[one]),
        book.entry(bank, 100_00, shares=[{"person_id": stranger, "amount": 1_00}]),
        book.entry(bank, 100_00, shares=[{"person_id": bank, "amount": 1_00}]),
        book.entry(ravi, 100_00, shares=[one]),
        book.entry(stranger, 100_00),
        book.transfer(bank, stranger, 1_00),
    ]
    for entry in bad:
        assert book.post("/transactions", entry).status_code == 422, entry
    assert owed(book) == {"Ravi": 0}


def test_people_are_kept_until_settled(book: Book) -> None:
    ravi = person(book, "Ravi", -250_00)
    path = f"/api/v1/people/{ravi}"
    refused = book.http.patch(path, json={"archived": True})
    assert (refused.status_code, refused.json()["code"]) == (409, "not_settled")
    assert book.http.patch(path, json={"name": "Ravi K"}).json()["name"] == "Ravi K"
    bank = book.account("bank", 1_000_00)
    book.post("/transactions", book.transfer(bank, ravi, 250_00))
    assert book.http.patch(path, json={"archived": True}).json()["archived"] is True
    assert Book().http.patch(path, json={"name": "Mine"}).status_code == 404
    # They aren't bank accounts.
    assert [a["id"] for a in book.get("/accounts")] == [bank]


def test_statement_lines_can_settle_up_and_match_a_split_bill(book: Book) -> None:
    file = b64encode(sample_pdf(BANK_ROWS)).decode()
    bank = book.account("bank", 0)
    lines = book.post("/statements/preview", {"file": file, "account_id": bank}).json()["lines"]
    spent = next(line for line in lines if line["description"] == "upiswiggy")
    repaid = next(line for line in lines if line["description"] == "samplefriend")
    ravi = person(book, "Ravi")
    # Split by hand before the statement arrived: the whole payment is recognised.
    share = {"person_id": ravi, "amount": 200_00}
    book.spend(bank, spent["amount"], occurred_on=spent["occurred_on"], shares=[share])
    again = book.post("/statements/preview", {"file": file, "account_id": bank}).json()["lines"]
    assert again[spent["index"]]["status"] == "entered"

    body = {
        "file": file,
        "account_id": bank,
        "lines": [{"index": repaid["index"], "other_account_id": ravi}],
    }
    assert book.post("/statements/import", body).status_code == 200
    assert owed(book) == {"Ravi": 0}
    # Remembered for the next statement.
    other = book.account("bank", 0)
    lines = book.post("/statements/preview", {"file": file, "account_id": other}).json()["lines"]
    assert lines[repaid["index"]]["other_account_id"] == ravi


def test_an_entry_can_be_split_later(book: Book) -> None:
    bank = book.account("bank", 1_000_00)
    ravi = person(book, "Ravi")
    lunch = book.spend(bank, 330_00, occurred_on=str(TODAY - days(1)))
    split = book.entry(
        bank,
        330_00,
        occurred_on=str(TODAY - days(1)),
        shares=[{"person_id": ravi, "amount": 165_00}],
    )
    assert book.post(f"/transactions/{lunch}/replace", split).status_code == 200
    assert (book.balance(bank), owed(book)) == (670_00, {"Ravi": 165_00})
