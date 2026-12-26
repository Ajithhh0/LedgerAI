import { expect, test } from "@playwright/test";
import { addAccount, register } from "./helpers";

// Made up by apps/api/tests/sample_statement.py
const SAMPLE = "e2e/sample-card-statement.pdf";
const BANK_SAMPLE = "e2e/sample-bank-statement.pdf";

test("a card statement is reviewed, imported once, and becomes a bill to pay", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await page.goto("/activity");
  await page.getByRole("link", { name: "Import statement" }).click();
  await page.locator("input[type=file]").setInputFiles(SAMPLE);
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByText("₹2,868 to pay by", { exact: false })).toBeVisible();
  await page.getByLabel("Card name").fill("SBI Octane");

  // A person's name says nothing about what it was for, so the app has to ask.
  await page.getByRole("button", { name: "Import 10 entries" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Choose what RAVI KUMAR was for, or leave it out.",
  );
  if (process.env.SHOTS) {
    const project = test.info().project.name;
    await page.screenshot({ path: `${process.env.SHOTS}/${project}-import.png`, fullPage: true });
  }
  await page.getByLabel("Category for RAVI KUMAR").selectOption({ label: "Gifts & family" });
  await page.getByRole("button", { name: "Import 10 entries" }).click();
  await expect(page).toHaveURL("/activity");
  await expect(page.getByRole("button", { name: /RAVI KUMAR/ })).toContainText("₹800");

  await page.goto("/budget");
  await expect(page.getByText("₹9,000 of card EMIs comes in later bills")).toBeVisible();
  await page.getByRole("button", { name: /10-month EMI from December 2026/ }).click();
  await page.getByLabel("What was it for?").fill("Croma TV");
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  const loan = page.getByRole("button", { name: /Croma TV/ });
  await expect(loan).toContainText("9 left, last bill September 2027");
  await expect(loan).toContainText("₹1,100");
  if (process.env.SHOTS) {
    const project = test.info().project.name;
    await page.screenshot({ path: `${process.env.SHOTS}/${project}-loans.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Mark SBI Octane bill as paid" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Mark SBI Octane bill as paid" })).toBeHidden();

  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles(SAMPLE);
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByText("You've already imported everything")).toBeVisible();
  await page.getByRole("button", { name: "Update bill and EMIs" }).click();
  await expect(page).toHaveURL("/budget");
  await expect(page.getByRole("button", { name: /Croma TV/ })).toBeVisible();
});

test("a bank statement is answered shop by shop, and paybacks lower spending", async ({ page }) => {
  await register(page);
  await addAccount(page, "Cash", "Wallet", "500");
  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles(BANK_SAMPLE);
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByText("Balance ₹24,738.50.")).toBeVisible();
  await page.getByLabel("Account name").fill("Federal Bank");

  // The same shop twice is one question.
  const shop = page.getByRole("listitem").filter({ hasText: "paytm.s1sample" }).first();
  await expect(shop).toContainText("2 times");
  await expect(shop.getByLabel("Category for paytm.s1sample", { exact: true })).toHaveValue(
    /^category:/,
  );
  await page.getByLabel("Category for SAMPLE EMPLOYER").selectOption({ label: "Salary" });
  await page.getByLabel("Category for samplelandlord").selectOption({ label: "Rent" });
  if (process.env.SHOTS) {
    const project = test.info().project.name;
    await page.screenshot({ path: `${process.env.SHOTS}/${project}-bank.png`, fullPage: true });
  }
  await page
    .getByLabel("Category for samplefriend")
    .selectOption({ label: "Paid back: Takeout & eating out" });
  await expect(page.getByLabel("Category for ATM withdrawal").locator(":checked")).toHaveText(
    "To Wallet",
  );
  await page.getByRole("button", { name: "Import 10 entries" }).click();
  await expect(page).toHaveURL("/activity");

  // An entry that was paid back can still be opened and saved as it is.
  await page.getByRole("button", { name: /samplefriend/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/accounts");
  await expect(page.getByRole("button", { name: /Federal Bank/ })).toContainText("₹24,738.50");
});

test("a card with no bill yet imports its purchases", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await addAccount(page, "Credit card", "ICICI Amazon Pay", "3355.90");
  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles("e2e/sample-icici-statement.pdf");
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByText("₹3,355.90 owed so far. There's no bill yet")).toBeVisible();
  await expect(page.getByLabel("Card", { exact: true })).toContainText("ICICI Amazon Pay");
  for (const name of ["SAMPLE APPS", "SAMPLE CORNER STORE"])
    await page.getByLabel(`Category for ${name}`).selectOption({ label: "Shopping" });
  const refund = page.getByLabel("Category for REFUND FROM SHOP");
  await refund.selectOption({ label: "Paid back: Shopping" });
  await page.getByRole("button", { name: "Import 6 entries" }).click();
  await expect(page).toHaveURL("/activity");
  await page.goto("/accounts");
  await expect(page.getByRole("button", { name: /ICICI Amazon Pay/ })).toContainText("₹3,355.90");
});

test("importing a payment twice is warned about, and safe to delete", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await addAccount(page, "Credit card", "ICICI Amazon Pay", "3355.90");
  await page.evaluate(async () => {
    const accounts = await (await fetch("/api/v1/accounts")).json();
    const find = (kind: string) => accounts.find((a: { kind: string }) => a.kind === kind);
    const send = async (path: string, body: object) => {
      const response = await fetch(`/api/v1/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Budget-Client": "web" },
        body: JSON.stringify({ id: crypto.randomUUID(), ...body }),
      });
      if (!response.ok) throw new Error(await response.text());
    };
    await send("transactions", {
      kind: "transfer",
      amount: 125007,
      occurred_on: "2026-12-05",
      account_id: find("bank").id,
      to_account_id: find("card").id,
      note: "Card payment",
    });
    for (const { id, balance } of accounts)
      await send(`accounts/${id}/correct-balance`, { balance });
  });
  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles("e2e/sample-icici-statement.pdf");
  await page.getByRole("button", { name: "Read statement" }).click();
  for (const name of ["SAMPLE APPS", "SAMPLE CORNER STORE"])
    await page.getByLabel(`Category for ${name}`).selectOption({ label: "Shopping" });
  await page
    .getByLabel("Category for REFUND FROM SHOP")
    .selectOption({ label: "Paid back: Shopping" });
  await expect(page.getByText(/^You have Card payment on 5\sDec\.$/)).toBeVisible();
  await page.getByRole("checkbox", { name: /BBPS Payment received/ }).check();
  await expect(page.getByText(/^This adds it a second time\./)).toBeVisible();
  await expect(page.getByText("1 entry you ticked looks like")).toBeVisible();
  if (process.env.SHOTS)
    await page.screenshot({
      path: `${process.env.SHOTS}/${test.info().project.name}-twice.png`,
      fullPage: true,
    });
  await page.getByRole("button", { name: "Import 6 entries" }).click();
  await expect(page).toHaveURL("/activity");

  await page.getByRole("button", { name: /BBPS Payment received/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Delete" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: /BBPS Payment received/ })).toBeHidden();
  await page.goto("/accounts");
  await expect(page.getByRole("button", { name: /Federal Bank/ })).toContainText("₹50,000");
  await expect(page.getByRole("button", { name: /ICICI Amazon Pay/ })).toContainText("₹3,355.90");
});
