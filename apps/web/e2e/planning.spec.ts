import { expect, test, type Page } from "@playwright/test";
import { addAccount, addEntry, register } from "./helpers";

/** A date some days from now, as a date field wants it. */
function inDays(count: number) {
  const day = new Date();
  day.setDate(day.getDate() + count);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

async function addPlan(
  page: Page,
  button: string,
  { name, amount, days }: { name: string; amount: string; days: number },
) {
  await page.getByRole("button", { name: button }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel(/^Amount/).fill(amount);
  await sheet.getByLabel(/^Next (payday|due date)$/).fill(inDays(days));
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
}

async function addBudget(page: Page, category: string, amount: string) {
  await page.getByRole("button", { name: "Add budget" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText(category, { exact: true }).click();
  await sheet.getByLabel("Most you'll spend in a month").fill(amount);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
}

const hero = (page: Page) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /Safe to spend|Over today/ }) });

test("payday and bills decide what is safe to spend", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await page.goto("/budget");
  await addPlan(page, "Add income", { name: "Salary", amount: "60000", days: 10 });
  await addPlan(page, "Add a bill", { name: "Rent", amount: "10000", days: 3 });
  await expect(hero(page)).toContainText("₹4,000");

  // Paying the rent uses the money kept for it, not today's share.
  await page.goto("/");
  await page.getByRole("button", { name: "Mark Rent as paid" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("₹40,000 in bank and cash")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark Rent as paid" })).toBeHidden();
  await expect(hero(page)).toContainText("₹4,000");

  await addEntry(page, { amount: "4100", choices: { Category: "Shopping" } });
  await expect(page.getByRole("heading", { name: "Over today's limit by" })).toBeVisible();
  await expect(hero(page)).toContainText("₹100");
});

test("a budget warns before it is broken, and is hard to raise", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await page.goto("/budget");
  await addBudget(page, "Takeout & eating out", "1000");

  await page.goto("/");
  await addEntry(page, { amount: "950", choices: { Category: "Takeout & eating out" } });
  await expect(page.getByText("Almost gone: only ₹50 left")).toBeVisible();

  await page.getByRole("button", { name: "Add entry" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText("Takeout & eating out", { exact: true }).click();
  await expect(sheet.getByText("₹50 left of ₹1,000 this month.")).toBeVisible();
  await sheet.getByLabel("Amount").fill("200");
  await expect(
    sheet.getByText("This puts you ₹150 over your ₹1,000 budget this month."),
  ).toBeVisible();

  await page.goto("/budget");
  await page.getByRole("button", { name: /Takeout/ }).click();
  await sheet.getByLabel("Most you'll spend in a month").fill("2000");
  await sheet.getByRole("button", { name: "Request raise" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(
    "Write down why you need this, in a few words.",
  );
  await sheet.getByLabel("Why raise this budget?").fill("My parents are visiting");
  await sheet.getByRole("button", { name: "Request raise" }).click();
  await expect(page.getByText(/Rises to ₹2,000/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Takeout/ })).toContainText("of ₹1,000");
  await page.getByRole("button", { name: "Cancel it" }).click();
  await expect(page.getByText(/Rises to/)).toBeHidden();
});

test("money in a piggy bank is no longer offered", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "10000");
  await page.goto("/budget");
  await addPlan(page, "Add income", { name: "Salary", amount: "60000", days: 10 });
  await page.goto("/savings");
  await page.getByRole("button", { name: "New piggy bank" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("What are you saving for?").fill("Goa trip");
  await sheet.getByLabel("Goal (optional)").fill("5000");
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Put money in Goa trip" }).click();
  await sheet.getByLabel("Amount").fill("2000");
  await sheet.getByRole("button", { name: "Put in" }).click();
  await expect(
    page.getByRole("main").getByRole("listitem").filter({ hasText: "Goa trip" }),
  ).toContainText("₹2,000 of ₹5,000");
  await page.goto("/");
  await expect(hero(page)).toContainText("₹800");
});

test("a whole loan can't be entered as one month's EMI", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await page.goto("/budget");
  await page.getByRole("button", { name: "Add an EMI" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Bike");
  await sheet.getByLabel("EMI each month").fill("60000");
  await sheet.getByLabel("EMIs left to pay").fill("24");
  await sheet.getByLabel("Still owed (optional)").fill("60000");
  await sheet.getByLabel("Yearly interest % (optional)").fill("0");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(
    "That's the whole loan. Enter only what you pay each month.",
  );
  await sheet.getByLabel("EMI each month").fill("2500");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: /^Bike/ })).toContainText("₹2,500");
});
