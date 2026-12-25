import assert from "node:assert/strict";
import { test } from "node:test";
import { allocate, ownPart, splitByItem } from "./split.ts";

test("every paisa is shared out", () => {
  assert.deepEqual(allocate(100_00, [1, 1, 1]), [3334, 3333, 3333]);
  assert.deepEqual(allocate(5, [1, 0, 1]), [3, 0, 2]);
  assert.deepEqual(allocate(100, [0, 0]), [0, 0]);
  for (let total = 0; total < 500; total += 7) {
    const parts = allocate(total, [3, 1, 4, 1, 5]);
    assert.equal(
      parts.reduce((a, b) => a + b, 0),
      total,
    );
  }
});

test("tax follows what each person had", () => {
  const items = [
    { amount: 600_00, who: ["me"] },
    { amount: 200_00, who: ["ravi"] },
    { amount: 200_00, who: [] },
  ];
  // ₹1,000 of food and ₹50 of tax.
  assert.deepEqual(splitByItem(1_050_00, items, ["me", "ravi"]), [735_00, 315_00]);
  // A discount works the same way.
  assert.deepEqual(splitByItem(900_00, items, ["me", "ravi"]), [630_00, 270_00]);
});

test("the user's own part", () => {
  assert.equal(ownPart({ amount: 100, shares: [{ person_id: "a", amount: 60 }] }), 40);
  assert.equal(ownPart({ amount: 100, shares: [] }), 100);
});
