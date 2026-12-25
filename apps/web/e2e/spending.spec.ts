import { expect, test } from "@playwright/test";
import { addAccount, register } from "./helpers";

test("charts show where the month went, and shops can be named", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "90000");
  // A month of entries, through the API because typing them would take minutes.
  const today = await page.evaluate(async () => {
    const get = async (path: string) => (await fetch(`/api/v1/${path}`)).json();
    const [bank] = await get("accounts");
    const categories = await get("categories");
    const now = new Date();
    const add = async (
      ago: number,
      key: string,
      amount: number,
      note: string,
      kind = "expense",
    ) => {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 12);
      const response = await fetch("/api/v1/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Budget-Client": "web" },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          kind,
          amount: amount * 100,
          occurred_on: day.toLocaleDateString("en-CA"),
          account_id: bank.id,
          category_id: categories.find((c: { key: string }) => c.key === key).id,
          note,
        }),
      });
      if (!response.ok) throw new Error(await response.text());
    };
    // All on one day at the start of a month, spread out otherwise.
    const day = (back: number) => Math.min(back, now.getDate() - 1);
    await add(day(0), "groceries", 1840, "SAMPLE MART");
    await add(day(20), "rent", 7000, "Landlord");
    for (const back of [1, 2, 3, 6, 7, 8, 9, 10, 13, 14, 15]) {
      await add(day(back), "takeout", 95, "paytm-1234");
      await add(day(back + 1), "tea_snacks", 20 + back, "Tea stall");
    }
    await add(day(5), "takeout", 606, "upiswiggy");
    await add(day(12), "fuel", 900, "Fuel station");
    await add(day(4), "transport", 2400, "9000000000", "income");
    return now.getDate();
  });
  await page.goto("/");
  await page.getByRole("link", { name: "See charts" }).click();
  await expect(page.getByRole("heading", { name: "Spending", exact: true })).toBeVisible();
  await expect(page.getByText(/less ₹2,400 that came back in Transport/)).toBeVisible();
  const check = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Check these" }) });
  await expect(check.getByRole("button", { name: /9000000000/ })).toContainText("₹2,400");

  // The arrow keys read out one day at a time, and the table has them all.
  const days = page.getByRole("slider", { name: "Spending day by day" });
  await days.focus();
  await page.keyboard.press("End");
  await expect(days).toHaveAttribute("aria-valuetext", /^Today: ₹[\d,]+$/);
  await page.getByText("Show as a table").first().click();
  await expect(page.getByRole("row")).toHaveCount(today + 1);
  await page.getByText("Show as a table").first().click();

  await page.getByRole("button", { name: /paytm-1234/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("What do you call it?").fill("Canteen");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const canteen = page.getByRole("button", { name: /^Canteen/ });
  await expect(canteen).toContainText("₹1,045");
  await expect(canteen).toContainText("11 times, about ₹95 each");
  if (process.env.SHOTS) {
    const project = test.info().project.name;
    await expect(page.getByText("Name saved")).toBeHidden({ timeout: 10_000 });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({
        path: `${process.env.SHOTS}/${project}-spending-${scheme}.png`,
        fullPage: true,
      });
    }
  }

  await page.getByRole("button", { name: /^Takeout & eating out/ }).click();
  await expect(page.getByLabel("Category")).toHaveValue(/.+/);
  await expect(page.getByRole("paragraph").filter({ hasText: /^₹1,651$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^SAMPLE MART/ })).toBeHidden();
  await page.goto("/activity");
  await expect(page.getByRole("button", { name: /^Canteen/ }).first()).toBeVisible();
});
