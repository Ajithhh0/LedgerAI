import { expect, test } from "@playwright/test";
import { addAccount, register } from "./helpers";

test("the forecast says what will be left at payday", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "20000");
  await page.goto("/savings");
  await expect(page.getByText(/^After 3 more weeks of entries/)).toBeVisible();

  await page.evaluate(async () => {
    const get = async (path: string) => (await fetch(`/api/v1/${path}`)).json();
    const [bank] = await get("accounts");
    const categories = await get("categories");
    const find = (key: string) => categories.find((c: { key: string }) => c.key === key).id;
    const send = async (path: string, body: object) => {
      const response = await fetch(`/api/v1/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Budget-Client": "web" },
        body: JSON.stringify({ id: crypto.randomUUID(), account_id: bank.id, ...body }),
      });
      if (!response.ok) throw new Error(await response.text());
    };
    const day = (ahead: number) => {
      const now = new Date();
      const then = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, 12);
      return then.toLocaleDateString("en-CA");
    };
    const spend = (ago: number, amount: number, key: string, note: string) =>
      send("transactions", {
        kind: "expense",
        amount: amount * 100,
        occurred_on: day(-ago),
        category_id: find(key),
        note,
      });
    for (let ago = 1; ago <= 28; ago++) await spend(ago, 200, "groceries", "Shop");
    await spend(10, 6000, "transport", "Train tickets");
    await send("commitments", {
      kind: "income",
      name: "Salary",
      amount: 2300000,
      category_id: categories.find((c: { kind: string }) => c.kind === "income").id,
      first_due_on: day(10),
      every_months: 1,
      installments: null,
    });
  });
  await page.reload();

  // 20,000 less 5,600 and 6,000 is 8,400, and ten more days cost 2,000.
  const forecast = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Forecast" }) });
  await expect(forecast.getByText("About ₹6,400 left")).toBeVisible();
  await expect(forecast.getByText("₹8,400", { exact: true })).toBeVisible();
  await expect(forecast.getByText("You're on course to make it.")).toBeVisible();
  await expect(forecast.getByText(/₹6,000 to Train tickets/)).toBeVisible();
  await expect(forecast.getByRole("listitem")).toHaveCount(6);
  await expect(forecast.getByRole("listitem").first()).toContainText("₹23,000 in");
  if (process.env.SHOTS)
    await page.screenshot({
      path: `${process.env.SHOTS}/${test.info().project.name}-forecast.png`,
      fullPage: true,
    });
});
