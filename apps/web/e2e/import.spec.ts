import { expect, test } from "@playwright/test";
import { addAccount, register } from "./helpers";

// Made up by apps/api/tests/sample_statement.py
const SAMPLE = "e2e/sample-statement.pdf";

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
  await page.getByRole("button", { name: "Mark SBI Octane bill as paid" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Mark SBI Octane bill as paid" })).toBeHidden();

  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles(SAMPLE);
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByText("You've already imported everything")).toBeVisible();
});
