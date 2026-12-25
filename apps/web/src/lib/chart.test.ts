import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, niceMax } from "./chart.ts";

test("axes end on round figures", () => {
  assert.deepEqual(
    [0, 1, 3, 95, 100, 101, 4000, 5001].map(niceMax),
    [1, 1, 5, 100, 100, 200, 5000, 10000],
  );
});

test("months cross years", () => {
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
});
