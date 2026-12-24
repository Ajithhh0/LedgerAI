"""A signed-in user, with shortcuts for the calls the ledger and planning tests make."""

from datetime import date, timedelta
from typing import Any
from uuid import uuid4

from conftest import make_client
from fastapi.testclient import TestClient

from budget_api.core.clock import today_in

TODAY = today_in("Asia/Kolkata")


def new_id() -> str:
    return str(uuid4())


class Book:
    def __init__(self) -> None:
        self.http: TestClient = make_client()
        user = {
            "email": f"{uuid4()}@example.com",
            "password": "correct horse",
            "display_name": "Asha",
        }
        assert self.post("/auth/register", user).status_code == 201
        self.categories = {c["key"]: c["id"] for c in self.get("/categories")}

    def get(self, path: str) -> Any:
        response = self.http.get(f"/api/v1{path}")
        assert response.status_code == 200, response.text
        return response.json()

    def post(self, path: str, body: dict[str, Any]) -> Any:
        return self.http.post(f"/api/v1{path}", json=body)

    def put(self, path: str, body: dict[str, Any]) -> Any:
        return self.http.put(f"/api/v1{path}", json=body)

    def account(self, kind: str = "bank", balance: int = 0) -> str:
        body = {"id": new_id(), "kind": kind, "name": kind.title(), "balance": balance}
        response = self.post("/accounts", body)
        assert response.status_code == 200, response.text
        return str(response.json()["id"])

    def balance(self, account_id: str) -> int:
        return next(int(a["balance"]) for a in self.get("/accounts") if a["id"] == account_id)

    def entry(self, account: str, amount: int, category: str = "takeout", **extra: Any) -> Any:
        return {
            "id": new_id(),
            "kind": "expense",
            "amount": amount,
            "occurred_on": str(TODAY),
            "account_id": account,
            "category_id": self.categories[category],
        } | extra

    def spend(self, account: str, amount: int, category: str = "takeout", **extra: Any) -> str:
        entry = self.entry(account, amount, category, **extra)
        response = self.post("/transactions", entry)
        assert response.status_code == 200, response.text
        return str(entry["id"])

    def transfer(self, source: str, target: str, amount: int) -> Any:
        return self.entry(source, amount, kind="transfer", category_id=None, to_account_id=target)

    def items(self) -> list[Any]:
        return list(self.get("/transactions")["items"])

    def commitment(self, kind: str, account: str, amount: int, due: date, **extra: Any) -> str:
        category = {"income": "salary", "emi": "emi", "bill": "rent"}[kind]
        body = {
            "id": new_id(),
            "kind": kind,
            "name": kind.title(),
            "amount": amount,
            "first_due_on": str(due),
            "account_id": account,
            "category_id": self.categories[category],
        } | extra
        response = self.post("/commitments", body)
        assert response.status_code == 200, response.text
        return str(body["id"])

    def allowance(self) -> Any:
        return self.get("/budget")["allowance"]


def days(count: int) -> timedelta:
    return timedelta(days=count)
