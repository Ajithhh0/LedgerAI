import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { addAccount, addEntry, register } from "./helpers";

/** The server stops answering, as when Tailscale is off or the Mac is asleep. */
const serverDown = (context: BrowserContext) =>
  context.route("**/api/**", (route) => route.abort());
const serverUp = (context: BrowserContext) => context.unroute("**/api/**");

const wake = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("online")));

test.describe("server unreachable", () => {
  // Requests can't be intercepted on their way through a service worker.
  test.use({ serviceWorkers: "block" });

  test("entries made while the server is away sync once it is back", async ({ page, context }) => {
    await register(page);
    await addAccount(page, "Bank account", "Federal Bank", "1000");
    await page.goto("/");
    await expect(page.getByText("₹1,000 in bank and cash")).toBeVisible();

    await serverDown(context);
    await addEntry(page, { amount: "20", choices: { Category: "Tea & snacks" }, note: "Chai" });
    await addEntry(page, { amount: "300", choices: { Category: "Groceries" }, note: "Rice" });
    await expect(page.getByText("2 waiting to sync.")).toBeVisible();

    // Change one and delete the other before either is sent.
    await page.getByRole("button", { name: /Chai/ }).click();
    await page.getByLabel("Amount").fill("25");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: /Chai/ })).toContainText("₹25");
    await page.getByRole("button", { name: /Rice/ }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("button", { name: /Rice/ })).toHaveCount(0);

    await serverUp(context);
    await wake(page);
    await expect(page.getByText(/waiting to sync/)).toBeHidden();
    await expect(page.getByText("₹975 in bank and cash")).toBeVisible();
    await expect(page.getByRole("button", { name: /Chai/ })).toHaveCount(1);
  });

  test("takeout entered while the server is away ends the streak at once", async ({
    page,
    context,
  }) => {
    await register(page);
    await addAccount(page, "Bank account", "Federal Bank", "1000");
    await page.goto("/");
    await expect(page.getByRole("link", { name: "0 days without takeout" })).toBeVisible();
    await page.getByRole("link", { name: "0 days without takeout" }).click();
    await expect(page.getByRole("img", { name: "Today: none so far" })).toBeVisible();
    await page.getByRole("link", { name: "Activity" }).click();
    await serverDown(context);
    await addEntry(page, { amount: "250", choices: { Category: "Takeout & eating out" } });
    await page.getByRole("link", { name: "Savings" }).click();
    await expect(page.getByRole("button", { name: /^Today: takeout/ })).toBeVisible();

    await serverUp(context);
    await wake(page);
    await expect(page.getByText(/waiting to sync/)).toBeHidden();
    await expect(page.getByRole("button", { name: /^Today: takeout/ })).toBeVisible();
  });

  test("a lost answer does not record the entry twice, even if it is then edited", async ({
    page,
    context,
  }) => {
    await register(page);
    await addAccount(page, "Bank account", "Federal Bank", "1000");
    await page.goto("/activity");
    // The server saves the entry, but the reply never arrives.
    await context.route("**/api/v1/transactions", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fetch();
      await route.abort();
    });
    await addEntry(page, { amount: "100", choices: { Category: "Fuel" }, note: "Petrol" });
    await expect(page.getByText("1 waiting to sync.")).toBeVisible();
    await page
      .getByRole("button", { name: /Petrol/ })
      .first()
      .click();
    await page.getByLabel("Amount").fill("150");
    await page.getByRole("button", { name: "Save" }).click();

    // Let an attempt that is under way finish losing its answer first.
    await context.unrouteAll({ behavior: "wait" });
    await wake(page);
    await expect(page.getByText("Waiting to sync", { exact: true })).toBeHidden();
    await expect(page.getByRole("button", { name: /Petrol/ })).toHaveCount(1);
    await page.goto("/accounts");
    await expect(page.getByRole("button", { name: /Federal Bank/ })).toContainText("₹850");
  });
});

test("the app opens with no connection at all", async ({ page, context, browserName }) => {
  test.skip(browserName === "webkit", "Playwright can't take WebKit service workers offline");
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "1000");
  await page.waitForFunction(async () => {
    const cache = await caches.open("pages-v1");
    return (await cache.keys()).some((key) => new URL(key.url).pathname === "/settings");
  });
  // The saved copy of the data is written about a second after it changes.
  await page.waitForTimeout(1500);

  await context.setOffline(true);
  await page.goto("/");
  await expect(page.getByText("₹1,000 in bank and cash")).toBeVisible();
  await addEntry(page, { amount: "50", choices: { Category: "Transport" }, note: "Bus" });
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Activity" })
    .click();
  await expect(page.getByRole("button", { name: /Bus/ })).toBeVisible();
  // Reopening the app, more than once, keeps what was entered and what was loaded.
  for (let opened = 0; opened < 2; opened += 1) {
    await page.waitForTimeout(1500);
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Bus/ })).toBeVisible();
    await expect(page.getByText("₹1,000 in bank and cash")).toBeVisible();
  }

  await context.setOffline(false);
  await wake(page);
  await expect(page.getByText(/waiting to sync/)).toBeHidden();
  await expect(page.getByText("₹950 in bank and cash")).toBeVisible();
  await expect(page.getByRole("button", { name: /Bus/ })).toHaveCount(1);
});
