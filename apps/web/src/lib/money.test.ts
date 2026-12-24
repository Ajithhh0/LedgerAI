import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMoney, moneyToInput, parseMoney } from "./money.ts";

test("reads what people type, exactly", () => {
  const cases: [string, string, number | null][] = [
    ["120", "INR", 12000],
    ["1,23,456.7", "INR", 12345670],
    ["0.29", "INR", 29],
    [".5", "INR", 50],
    ["1.15", "INR", 115],
    ["-20", "INR", -2000],
    ["500", "JPY", 500],
    ["1.234", "KWD", 1234],
    ["1.234", "INR", null],
    ["1.5", "JPY", null],
    ["", "INR", null],
    [".", "INR", null],
    ["12abc", "INR", null],
    ["1.2.3", "INR", null],
    ["99999999999999", "INR", null],
  ];
  for (const [text, currency, expected] of cases) {
    assert.equal(parseMoney(text, currency), expected, `${text} ${currency}`);
  }
});

test("input text converts back to the same amount", () => {
  for (const currency of ["INR", "JPY", "KWD"]) {
    for (const minor of [0, 1, 5, 99, 100, 1005, 123456789, -250]) {
      assert.equal(parseMoney(moneyToInput(minor, currency), currency), minor);
    }
  }
});

test("shows rupees with Indian grouping", () => {
  assert.equal(formatMoney(12345600, "INR"), "₹1,23,456");
  assert.equal(formatMoney(12050, "INR"), "₹120.50");
});
