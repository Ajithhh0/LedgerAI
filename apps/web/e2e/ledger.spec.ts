import { expect, test } from "@playwright/test";
import { addAccount, addEntry, register } from "./helpers";

test("spending on a card, paying its bill, then fixing a mistake", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await addAccount(page, "Credit card", "SBI Octane", "1000");

  await page.goto("/activity");
  await addEntry(page, {
    amount: "450.50",
    choices: { Category: "Takeout & eating out", "Paid from": "SBI Octane" },
  });
  await addEntry(page, {
    amount: "1450.50",
    choices: { Type: "Moved", From: "Federal Bank", To: "SBI Octane" },
  });
  await page.goto("/accounts");
  await expect(page.getByRole("button", { name: /Federal Bank/ })).toContainText("₹48,549.50");
  await expect(page.getByRole("button", { name: /SBI Octane/ })).toContainText("₹0");

  // Only the meal is spending; paying the card is not.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Spent in/ })).toContainText("₹450.50");

  await page.goto("/activity");
  await page.getByRole("button", { name: /Takeout/ }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Amount")).toHaveValue("450.50");
  await sheet.getByLabel("Amount").fill("400");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /Takeout/ })).toContainText("₹400");

  await page.getByRole("button", { name: /Takeout/ }).click();
  await sheet.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: /Takeout/ })).toHaveCount(0);
});

test("a balance can be corrected to match the bank", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "1000");
  await page.getByRole("button", { name: /Federal Bank/ }).click();
  await page.getByLabel("Balance now").fill("940");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /Federal Bank/ })).toContainText("₹940");
  await page.goto("/settings");
  await expect(page.getByLabel("Currency")).toBeDisabled();
});

test("reopening the app never freezes on saved data", async ({ page }) => {
  await register(page);
  await page.goto("/settings");
  // The freeze depended on timing, so one try would prove little.
  for (let opened = 0; opened < 15; opened += 1) {
    await page.reload();
    await expect(page.getByLabel("Currency")).toHaveValue("INR");
  }
});

test("a card added as a bank account can be changed to a card", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "30000");
  await addAccount(page, "Bank account", "Amazon Pay", "4000.50");
  await page.getByRole("button", { name: "Amazon Pay" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText("Credit card", { exact: true }).click();
  await expect(sheet.getByLabel("Amount you owe now")).toHaveValue("4000.50");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: "Amazon Pay" })).toContainText("₹4,000.50owed");
});

test("pages change at once, without freezing taps", async ({ page }) => {
  await register(page);
  await page.evaluate(() => {
    const start = document.startViewTransition?.bind(document);
    if (start)
      document.startViewTransition = (...args) => {
        document.title = "frozen";
        return start(...args);
      };
  });
  for (const name of ["Budget", "Savings", "Activity"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(`${name} · LedgerAI`);
  }
});
