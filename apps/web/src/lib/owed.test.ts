import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, Budget, CardLoan, Commitment, Person } from "@budget/api-client";
import { whatIsOwed } from "./owed.ts";

const plan = (over: Partial<Commitment>) =>
  ({
    id: "x",
    kind: "bill",
    name: "Rent",
    amount: 700,
    every_months: 1,
    archived: false,
    next_due_on: "2027-01-05",
    installments_left: null,
    ends_on: null,
    loan: null,
    ...over,
  }) as Commitment;
const budget = {
  allowance: { bills: 900, card_dues: 75, people_dues: 30 },
  card_bills: [{ account_id: "card", left: 75, due_on: "2027-01-11" }],
} as Budget;

test("adds up debts once and what leaves every month", () => {
  const owed = whatIsOwed(
    [
      { id: "bank", kind: "bank", name: "Bank", balance: 5000 },
      { id: "card", kind: "card", name: "Card", balance: -424 },
      { id: "spare", kind: "card", name: "In credit", balance: 10 },
    ] as Account[],
    [
      plan({}),
      plan({ amount: 1200, every_months: 12 }),
      plan({ kind: "income", amount: 23000 }),
      plan({ kind: "emi", name: "Bike", amount: 50, installments_left: 4 }),
      plan({
        kind: "emi",
        name: "Laptop",
        amount: 25,
        installments_left: 24,
        loan: { outstanding: 600, interest_left: 0, next_interest: 0, next_principal: 25 },
      }),
      plan({ kind: "emi", name: "Finished", installments_left: 0, next_due_on: null }),
      plan({ kind: "emi", name: "Stopped", installments_left: 3, archived: true }),
    ],
    [{ monthly: 48, outstanding: 348 } as CardLoan],
    [
      { id: "a", name: "Ravi", balance: -30 },
      { id: "b", name: "Owes me", balance: 500 },
    ] as Person[],
    budget,
  );
  assert.deepEqual(
    owed.debts.map(({ name, amount }) => [name, amount]),
    [
      ["Card", 424], // its EMIs are inside this figure already
      ["Bike", 200],
      ["Laptop", 600],
      ["Ravi", 30],
    ],
  );
  assert.equal(owed.total, 1254);
  assert.deepEqual(owed.each, { bills: 800, emis: 75, cardEmis: 48 });
  assert.equal(owed.everyMonth, 923);
  assert.equal(owed.beforePayday, 1005);
});

test("a typed bill wins over a balance that is behind", () => {
  const bill = { account_id: "card", left: 200, later: 50, due_on: "2027-01-17", typed: true };
  const { total } = whatIsOwed(
    [{ id: "card", kind: "card", name: "Card", balance: -100 }] as Account[],
    [],
    [],
    [],
    { ...budget, card_bills: [bill] } as Budget,
  );
  assert.equal(total, 250);
});
