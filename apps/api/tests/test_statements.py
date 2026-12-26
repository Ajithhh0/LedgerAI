from base64 import b64encode
from datetime import date
from typing import Any
from uuid import UUID

import pytest
from book import TODAY, Book, days, new_id
from sample_statement import BANK_ROWS, ICICI_ROWS, ROWS, sample_pdf
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from budget_api.auth.models import User
from budget_api.core.db import get_engine
from budget_api.core.errors import AppError
from budget_api.ledger.models import Account
from budget_api.statements.categorise import guess
from budget_api.statements.parsers import federal_bank, icici_card, sbi_card
from budget_api.statements.parsers.base import Line, LineKind
from budget_api.statements.service import loan_dues


@pytest.fixture
def book() -> Book:
    return Book()


def upload(pdf: bytes | None = None, **extra: Any) -> dict[str, Any]:
    return {"file": b64encode(pdf or sample_pdf()).decode()} | extra


def preview(book: Book, **extra: Any) -> Any:
    response = book.post("/statements/preview", upload(**extra))
    assert response.status_code == 200, response.text
    return response.json()


def choices(book: Book, seen: Any) -> list[dict[str, Any]]:
    """What the user would send after accepting every suggestion for the new lines."""
    fallback = {True: "other_income", False: "other_expense"}
    result = []
    for line in seen["lines"]:
        if line["status"] != "new":
            continue
        choice = {"index": line["index"]}
        if line["other_account_id"]:
            choice["other_account_id"] = line["other_account_id"]
        else:
            choice["category_id"] = (
                line["category_id"] or book.categories[fallback[line["money_in"]]]
            )
        if due := line["settles"]:
            choice |= {"commitment_id": due["commitment_id"], "due_on": due["due_on"]}
        result.append(choice)
    return result


def test_parses_every_line_and_leaves_out_installments() -> None:
    statement = sbi_card.parse("\n".join(ROWS))
    assert (statement.digits, statement.statement_on) == ("42", date(2026, 12, 15))
    assert statement.due_on == date(2027, 1, 4)
    assert (statement.total_due, statement.minimum_due) == (2_868_00, 1_250_00)
    assert statement.closing == 11_868_00
    lines = [(line.kind, line.amount, line.description) for line in statement.lines]
    assert len(lines) == 10
    assert lines[0] == (LineKind.PAYMENT, 2_000_00, "PAYMENT RECEIVED 000UP0000000001")
    assert (LineKind.SPENT, 10_000_00, "CROMA") in lines
    assert (LineKind.FEE, 18_00, "IGST on charges") in lines


@pytest.mark.parametrize("index", range(13, len(ROWS)))
def test_a_missing_line_is_always_noticed(index: int) -> None:
    rows = ROWS[:index] + ROWS[index + 1 :]
    # These don't change what is owed: the heading, the installment and its conversion.
    harmless = (" M", "MERCHANT EMI 10,000.00", "+100.00)")
    if ROWS[index].endswith(harmless) or ROWS[index].startswith("TRANSACTIONS"):
        # Without both the EMI and its installment number, no EMIs are claimed.
        loans = sbi_card.parse("\n".join(rows)).loans
        assert len(loans) == (0 if ROWS[index].endswith((" M", "+100.00)")) else 1)
        return
    with pytest.raises(AppError, match="couldn't be read completely"):
        sbi_card.parse("\n".join(rows))


def test_guesses() -> None:
    names = {
        "SWIGGY INSTAMART": "groceries",
        "SWIGGY PVT LTD": "takeout",
        "SAMPLE FUEL STATION": "fuel",
        "STEAK HOUSE": None,  # "tea" only counts as a word of its own
        "RAVI KUMAR": None,
    }
    found = {name: guess(Line(TODAY, name, 1_00, LineKind.SPENT)) for name in names}
    assert found == names

    def eating(amount: int) -> str | None:
        return guess(Line(TODAY, "q12345", amount, LineKind.SPENT, shop_type="5812"))

    assert (eating(20_00), eating(180_00)) == ("tea_snacks", "takeout")


def test_locked_and_wrong_files(book: Book) -> None:
    locked = sample_pdf(password="secret")

    def code(**body: Any) -> str:
        response = book.post("/statements/preview", upload(**body))
        assert response.status_code == 422
        return str(response.json().get("code"))

    assert code(pdf=locked) == "password_needed"
    assert code(pdf=locked, password="nope") == "wrong_password"
    assert code(pdf=b"not a pdf") == "not_a_pdf"
    assert code(pdf=sample_pdf(["Hello"])) == "unsupported"
    assert code(pdf=sample_pdf(ROWS[:-2])) == "unreadable"
    assert preview(book, pdf=locked, password="secret")["digits"] == "42"


def test_a_new_card_starts_at_the_statement_balance(book: Book) -> None:
    bank = book.account("bank", 50_000_00)
    seen = preview(book)
    assert seen["account_id"] is None
    card = new_id()
    body = upload(account_id=card, new_account_name="SBI Octane", lines=choices(book, seen))
    for added in (10, 0):  # sending it again adds nothing
        assert book.post("/statements/import", body).json() == {"added": added}
        # Both balances already included all of this.
        assert book.balance(card) == -11_868_00
        assert book.balance(bank) == 50_000_00

    again = preview(book)
    assert again["account_id"] == card
    assert {line["status"] for line in again["lines"]} == {"imported"}

    november = book.get("/summary?month=2026-11")
    spent = {total["category_id"]: total["amount"] for total in november["by_category"]}
    assert spent[book.categories["takeout"]] == 500_00  # both identical orders count
    assert spent[book.categories["shopping"]] == 10_000_00

    # Its bills need it to stay a card.
    change = book.http.patch(f"/api/v1/accounts/{card}", json={"kind": "bank"})
    assert change.json()["code"] == "has_statements"


def test_only_the_bill_is_held_back_not_later_installments(book: Book) -> None:
    bank = book.account("bank", 50_000_00)
    seen = preview(book)
    card = new_id()
    lines = choices(book, seen)
    body = upload(account_id=card, new_account_name="SBI", lines=lines)
    assert book.post("/statements/import", body).status_code == 200
    budget = book.get("/budget")
    assert budget["allowance"]["card_dues"] == 2_868_00
    assert budget["allowance"]["card_later"] == 9_000_00
    assert budget["allowance"]["free"] == 50_000_00 - 2_868_00
    (bill,) = budget["card_bills"]
    assert (bill["left"], bill["minimum_left"], bill["due_on"]) == (
        2_868_00,
        1_250_00,
        "2027-01-04",
    )

    # Paying moves money from one side to the other, so what is free doesn't change.
    assert book.post("/transactions", book.transfer(bank, card, 2_868_00)).status_code == 200
    after = book.get("/budget")
    assert (after["card_bills"], after["allowance"]["card_dues"]) == ([], 0)
    assert after["allowance"]["free"] == budget["allowance"]["free"]


def test_entries_typed_by_hand_are_recognised(book: Book) -> None:
    card = book.account("card", -500_00)
    book.spend(card, 250_00, occurred_on="2026-11-21")
    book.spend(card, 800_00, "gifts", occurred_on="2026-12-09")  # too far from 3 December
    seen = preview(book, account_id=card)
    status = [line["status"] for line in seen["lines"] if line["description"] == "SWIGGY PVT LTD"]
    assert sorted(status) == ["entered", "new"]
    assert sum(line["status"] == "entered" for line in seen["lines"]) == 1


def test_lines_after_the_balance_was_entered_change_it(book: Book) -> None:
    bank, card = book.account("bank", 50_000_00), book.account("card", -1_000_00)
    with get_engine().begin() as connection:
        connection.execute(text("UPDATE accounts SET created_at = '2026-12-01 12:00+00'"))
    seen = preview(book, account_id=card)
    body = upload(account_id=card, lines=choices(book, seen))
    assert book.post("/statements/import", body).json() == {"added": 10}
    # +2,000 paid, +100 cashback, -168 charges, -800 spent on the 3rd. Earlier ones don't count.
    assert book.balance(card) == -1_000_00 + 2_000_00 + 100_00 - 168_00 - 800_00
    assert book.balance(bank) == 48_000_00


def test_card_emis_keep_their_names_across_statements(book: Book) -> None:
    card = book.account("card", -11_868_00)

    def load(rows: list[str]) -> None:
        body = upload(sample_pdf(rows), account_id=card, lines=[])
        assert book.post("/statements/import", body).status_code == 200

    load(ROWS)
    (loan,) = book.get("/card-loans")
    assert loan | {"id": None} == {
        "id": None,
        "account_id": card,
        "name": None,
        "booked_on": "2026-12-01",
        "months": 10,
        "left": 9,
        "monthly": 1_100_00,
        "outstanding": 9_000_00,
        "last_bill_on": "2027-09-15",
    }
    # Each of the nine still to come is paid when its own bill is, a month apart.
    with Session(get_engine()) as db:
        user = db.scalars(select(User).join(Account).where(Account.id == UUID(card))).one()
        dues = loan_dues(db, user)
    assert dues == [(date(2027, month, 4), 1_100_00) for month in range(2, 11)]
    path = f"/card-loans/{loan['id']}"
    assert book.put(path, {"name": "Croma"}).json()["name"] == "Croma"
    assert Book().put(path, {"name": "Mine now"}).status_code == 404

    # The next statement: one more installment billed, so one less of principal owed.
    following = "\n".join(ROWS)
    for old, new in {
        "15 Dec 2026": "20 Dec 2026",
        "EMI 01/10": "EMI 02/10",
        " 10000.00 1100": " 9000.00 1100",
        "\n2,000.00 2,100.00": "\n1,000.00 2,100.00",
        "168.00 11,868.00": "168.00 10,868.00",
    }.items():
        assert old in following
        following = following.replace(old, new)
    load(following.splitlines())
    (later,) = book.get("/card-loans")
    assert (later["name"], later["left"], later["outstanding"]) == ("Croma", 8, 8_000_00)
    load(ROWS)  # the older one again changes nothing
    assert book.get("/card-loans") == [later]


def test_reads_a_bank_statement() -> None:
    statement = federal_bank.parse("\n".join(BANK_ROWS))
    assert (statement.digits, statement.closing) == ("1234", 24_738_50)
    assert statement.statement_on == date(2026, 12, 6)
    lines = [(line.kind, line.amount, line.description) for line in statement.lines]
    assert lines == [
        (LineKind.CREDIT, 40_000_00, "SAMPLE EMPLOYER"),
        (LineKind.SPENT, 300_00, "samplesupermarket.1"),
        (LineKind.SPENT, 30_00, "paytm.s1sample"),
        (LineKind.SPENT, 30_00, "paytm.s1sample"),
        # The failed payment on the 28th and its refund cancel out.
        (LineKind.SPENT, 12_000_00, "samplelandlord"),
        (LineKind.SPENT, 2_000_00, "ATM withdrawal"),
        (LineKind.SPENT, 600_00, "upiswiggy"),
        (LineKind.CREDIT, 200_00, "samplefriend"),
        (LineKind.FEE, 1_50, "MOB ALERT"),
        (LineKind.SPENT, 1_500_00, "SAMPLE BOOKS"),
    ]


@pytest.mark.parametrize(
    "index", [i for i, row in enumerate(BANK_ROWS) if row[2:3] == "-" or "Balance" in row[:16]]
)
def test_a_missing_or_altered_bank_line_is_always_noticed(index: int) -> None:
    changed = BANK_ROWS[index].replace(".00 ", ".10 ", 1).replace(".50 ", ".60 ", 1)
    for replacement in ([], [changed]):
        rows = BANK_ROWS[:index] + replacement + BANK_ROWS[index + 1 :]
        with pytest.raises(AppError, match="couldn't be read completely"):
            federal_bank.parse("\n".join(rows))


def test_importing_a_bank_statement(book: Book) -> None:
    pdf = sample_pdf(BANK_ROWS)
    bank, cash = book.account("bank", 20_000_00), book.account("cash", 500_00)
    book.http.patch(f"/api/v1/accounts/{bank}", json={"name": "My Federal account"})
    with get_engine().begin() as connection:
        connection.execute(text("UPDATE accounts SET created_at = '2026-11-01 12:00+00'"))
        connection.execute(text("SET session_replication_role = replica"))  # to move the past
        connection.execute(text("UPDATE transactions SET occurred_on = '2026-11-01'"))
    rent = book.commitment("bill", bank, 12_000_00, date(2026, 12, 5))

    seen = preview(book, pdf=pdf)
    assert (seen["account_kind"], seen["account_id"], seen["bill"]) == ("bank", bank, None)
    by_name = {line["description"]: line for line in seen["lines"]}
    assert by_name["samplelandlord"]["settles"] == {
        "commitment_id": rent,
        "due_on": "2026-12-05",
        "name": "Bill",
    }
    assert by_name["ATM withdrawal"]["other_account_id"] == cash
    assert by_name["paytm.s1sample"]["category_id"] == book.categories["tea_snacks"]
    assert by_name["samplefriend"]["category_id"] is None

    lines = choices(book, seen)
    # A friend paying back their share lowers what the meal cost. It isn't income.
    repaid = next(line for line in lines if line["index"] == by_name["samplefriend"]["index"])
    repaid["category_id"] = book.categories["takeout"]
    body = upload(pdf, account_id=bank, lines=lines)
    for added in (10, 0):
        assert book.post("/statements/import", body).json() == {"added": added}
        # The bank has the last word: the balance now matches the statement.
        assert book.balance(bank) == 24_738_50
        assert book.balance(cash) == 2_500_00
    december = book.get("/summary?month=2026-12")
    spent = {total["category_id"]: total["amount"] for total in december["by_category"]}
    assert spent[book.categories["takeout"]] == 400_00
    assert december["income"] == 0
    commitment = next(c for c in book.get("/commitments") if c["id"] == rent)
    assert commitment["next_due_on"] == "2027-01-05"

    # Next time, the friend and the shop are remembered.
    again = {line["description"]: line for line in preview(book, pdf=pdf)["lines"]}
    assert again["samplefriend"]["category_id"] == book.categories["takeout"]
    assert again["ATM withdrawal"]["other_account_id"] == cash
    assert {line["status"] for line in again.values()} == {"imported"}
    assert preview(book, pdf=pdf, new_account=True)["account_id"] is None


def test_a_balance_stated_after_the_statement_wins(book: Book) -> None:
    pdf = sample_pdf(BANK_ROWS)
    bank = book.account("bank", 7_000_00)  # stated today, after the statement's last day
    seen = preview(book, pdf=pdf, account_id=bank)
    body = upload(pdf, account_id=bank, lines=choices(book, seen))
    assert book.post("/statements/import", body).status_code == 200
    assert book.balance(bank) == 7_000_00


def test_a_card_payment_seen_from_both_sides_counts_once(book: Book) -> None:
    bank = book.account("bank", 50_000_00)
    seen = preview(book)
    card = new_id()
    body = upload(account_id=card, new_account_name="SBI", lines=choices(book, seen))
    assert book.post("/statements/import", body).status_code == 200
    # The bank's own statement shows the same payment, here as the ATM line's amount and day.
    seen = preview(book, pdf=sample_pdf(BANK_ROWS), account_id=bank)
    assert [x["description"] for x in seen["lines"] if x["status"] == "entered"] == [
        "ATM withdrawal"
    ]


def test_names_filed_before_are_remembered(book: Book) -> None:
    card = book.account("card")
    earlier = str(TODAY - days(400))
    book.spend(card, 5_00, "health", note="RAVI KUMAR", occurred_on=earlier)
    seen = preview(book, account_id=card)
    line = next(line for line in seen["lines"] if line["description"] == "RAVI KUMAR")
    assert line["category_id"] == book.categories["health"]


def test_incomplete_choices_import_nothing(book: Book) -> None:
    bank, card = book.account("bank"), book.account("card")
    good = {"index": 9, "category_id": book.categories["gifts"]}
    for bad in (
        {"index": 0},
        {"index": 0, "other_account_id": card},
        {"index": 8},
        {"index": 99, "category_id": book.categories["gifts"]},
    ):
        body = upload(account_id=card, lines=[good, bad])
        assert book.post("/statements/import", body).status_code == 422
    assert all(item["note"] != "RAVI KUMAR" for item in book.items())
    # Someone else's card, and an account that isn't a card.
    for account in (Book().account("card"), bank):
        body = upload(account_id=account, lines=[good])
        assert book.post("/statements/import", body).status_code == 404


def test_a_typed_bill_is_held_back_until_paid(book: Book) -> None:
    bank, card = book.account("bank", 50_000_00), book.account("card", -30_000_00)
    path = f"/accounts/{card}/bill"
    bill = {
        "statement_on": str(TODAY - days(1)),
        "due_on": str(TODAY + days(17)),
        "total_due": 20_000_00,
        "minimum_due": 1_000_00,
        "later": 8_000_00,
    }
    for wrong in (
        {"minimum_due": 20_001_00},
        {"due_on": str(TODAY - days(2))},
        {"statement_on": str(TODAY + days(1))},
        {"total_due": 0},
    ):
        assert book.put(path, bill | wrong).status_code == 422
    assert book.put(f"/accounts/{bank}/bill", bill).status_code == 404
    assert Book().put(path, bill).status_code == 404

    for _ in range(2):  # typing it again replaces it
        assert book.put(path, bill).status_code == 204
    budget = book.get("/budget")
    (seen,) = budget["card_bills"]
    assert (seen["left"], seen["minimum_left"], seen["typed"]) == (20_000_00, 1_000_00, True)
    # Bought since the bill and not on EMI, so still held back.
    assert budget["allowance"]["card_dues"] == 22_000_00
    assert budget["allowance"]["card_later"] == 8_000_00

    # The bank asks for more than the app knew was owed.
    assert book.put(path, bill | {"total_due": 25_000_00}).status_code == 204
    allowance = book.allowance()
    assert (allowance["card_dues"], allowance["card_later"]) == (25_000_00, 8_000_00)
    assert book.balance(card) == -30_000_00

    book.post("/transactions", book.transfer(bank, card, 5_000_00))
    after = book.get("/budget")
    assert after["card_bills"][0]["left"] == 20_000_00
    assert after["allowance"]["free"] == allowance["free"]

    assert book.http.delete(f"/api/v1{path}").status_code == 204
    assert book.get("/budget")["card_bills"] == []


def test_a_statement_replaces_the_typed_bill(book: Book) -> None:
    card = book.account("card", -11_868_00)
    seen = preview(book, account_id=card)
    made = date.fromisoformat(seen["statement_on"])
    bill = {"due_on": str(made + days(18)), "total_due": 3_000_00}
    typed_on = {"statement_on": str(made + days(1))}
    assert book.put(f"/accounts/{card}/bill", bill | typed_on).status_code == 204
    body = upload(account_id=card, lines=[])
    assert book.post("/statements/import", body).status_code == 200
    (now,) = book.get("/budget")["card_bills"]
    assert (now["left"], now["typed"]) == (2_868_00, False)
    again = book.put(f"/accounts/{card}/bill", bill | typed_on)
    assert again.json()["code"] == "has_statement"
    assert len(book.get("/card-loans")) > 0


def test_reads_an_icici_card_before_its_bill() -> None:
    statement = icici_card.parse("\n".join(ICICI_ROWS))
    assert (statement.digits, statement.statement_on) == ("0042", date(2026, 12, 20))
    assert (statement.due_on, statement.closing) == (None, 3_355_90)
    assert [(line.kind, line.amount, line.description) for line in statement.lines] == [
        (LineKind.SPENT, 206_00, "RAZ*Swiggy"),
        (LineKind.SPENT, 705_10, "Sample Hypermarket"),
        (LineKind.SPENT, 195_00, "SAMPLE APPS"),
        (LineKind.SPENT, 2_299_80, "SAMPLE CORNER STORE"),
        (LineKind.PAYMENT, 1_250_07, "BBPS Payment received"),
        (LineKind.CREDIT, 50_00, "REFUND FROM SHOP"),
    ]


@pytest.mark.parametrize("index", [i for i, row in enumerate(ICICI_ROWS) if "r. " in row])
def test_a_missing_icici_line_is_always_noticed(index: int) -> None:
    with pytest.raises(AppError, match="couldn't be read completely"):
        icici_card.parse("\n".join(ICICI_ROWS[:index] + ICICI_ROWS[index + 1 :]))


def test_a_card_without_a_bill_yet_keeps_its_balance_and_typed_bill(book: Book) -> None:
    bank, card = book.account("bank", 10_000_00), book.account("card", -3_355_90)
    paid = book.transfer(bank, card, 1_250_07) | {"occurred_on": "2026-12-05"}
    assert book.post("/transactions", paid).status_code == 200
    fix = {"id": new_id(), "balance": -3_355_90}
    book.post(f"/accounts/{card}/correct-balance", fix)
    due = {"due_on": str(TODAY + days(10)), "statement_on": str(TODAY), "total_due": 3_000_00}
    assert book.put(f"/accounts/{card}/bill", due).status_code == 204

    pdf = sample_pdf(ICICI_ROWS)
    seen = preview(book, pdf=pdf, account_id=card)
    assert (seen["account_kind"], seen["bill"]) == ("card", None)
    # The payment typed in before is recognised.
    assert [x["description"] for x in seen["lines"] if x["status"] == "entered"] == [
        "BBPS Payment received"
    ]
    body = upload(pdf, account_id=card, lines=choices(book, seen))
    for added in (5, 0):
        assert book.post("/statements/import", body).json() == {"added": added}
        assert book.balance(card) == -3_355_90
    (bill,) = book.get("/budget")["card_bills"]
    assert (bill["left"], bill["typed"]) == (3_000_00, True)


def test_changing_an_import_from_before_the_balance_keeps_the_balance(book: Book) -> None:
    bank, card = book.account("bank", 10_000_00), book.account("card", -3_355_90)
    paid = book.transfer(bank, card, 1_250_07) | {"occurred_on": "2026-12-05", "note": "cred"}
    book.post("/transactions", paid)
    for account, balance in ((bank, 10_000_00), (card, -3_355_90)):
        fix = {"id": new_id(), "balance": balance}
        book.post(f"/accounts/{account}/correct-balance", fix)

    def right() -> bool:
        return (book.balance(bank), book.balance(card)) == (10_000_00, -3_355_90)

    def corrections() -> list[int]:
        note = "Imported, already in your balance"
        return [item["amount"] for item in book.items() if item["note"] == note]

    pdf = sample_pdf(ICICI_ROWS)
    seen = preview(book, pdf=pdf, account_id=card)
    (twice,) = [line for line in seen["lines"] if line["status"] == "entered"]
    assert twice["entered_as"] == {"occurred_on": "2026-12-05", "note": "cred"}
    lines = [*choices(book, seen), {"index": twice["index"], "other_account_id": bank}]
    assert book.post("/statements/import", upload(pdf, account_id=card, lines=lines)).json() == {
        "added": 6
    }
    assert right()
    assert len(corrections()) == 2  # one for each account
    by_note = {item["note"]: item for item in book.items()}

    # Deleting the payment that was added twice, also when the request is sent again.
    path = f"/transactions/{by_note['BBPS Payment received']['id']}/reverse"
    reversal = {"id": new_id()}
    for _ in range(2):
        assert book.post(path, reversal).status_code == 204
        assert right()
    assert len(corrections()) == 1  # the bank's had nothing left to correct

    # A new amount, then another account, which it does take the money from.
    shop = by_note["SAMPLE CORNER STORE"]
    changed = book.entry(card, 2_000_00, "shopping", occurred_on="2026-12-16")
    for _ in range(2):
        assert book.post(f"/transactions/{shop['id']}/replace", changed).status_code == 200
        assert right()
    moved = book.entry(bank, 2_000_00, "shopping", occurred_on="2026-12-16")
    assert book.post(f"/transactions/{changed['id']}/replace", moved).status_code == 200
    assert (book.balance(bank), book.balance(card)) == (8_000_00, -3_355_90)

    # Nothing left of the import, and the balance still stands.
    for name in ("RAZ*Swiggy", "Sample Hypermarket", "SAMPLE APPS", "REFUND FROM SHOP"):
        book.post(f"/transactions/{by_note[name]['id']}/reverse", {"id": new_id()})
        assert book.balance(card) == -3_355_90
    assert corrections() == []
