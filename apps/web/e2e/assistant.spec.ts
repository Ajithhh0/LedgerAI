import { expect, test, type Page } from "@playwright/test";
import { addAccount, addEntry, register } from "./helpers";

test.use({ serviceWorkers: "block" }); // so the AI's answers below can be made up

async function turnOn(page: Page) {
  await page.route("**/api/v1/ai", (route) =>
    route.fulfill({ json: { status: "ready", model: "test", elsewhere: null } }),
  );
  await page.goto("/settings");
  const saved = page.waitForResponse("**/api/v1/auth/me");
  await page.getByLabel("Suggest categories and review my month").check();
  await saved;
}

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  const project = test.info().project.name;
  await page.screenshot({ path: `${process.env.SHOTS}/${project}-${name}.png`, fullPage: true });
};

test("the AI is off at first, and says so when it can't be reached", async ({ page }) => {
  await register(page);
  await page.goto("/settings");
  const box = page.getByLabel("Suggest categories and review my month");
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.getByText("Ollama isn't running", { exact: false })).toBeVisible();
  await page.reload();
  await expect(box).toBeChecked();
  await shot(page, "ai-settings");
});

test("a suggested category is used only once it's tapped", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "50000");
  await turnOn(page);
  const categories = await (await page.request.get("/api/v1/categories")).json();
  const gifts = categories.find((category: { key: string }) => category.key === "gifts");
  await page.route("**/api/v1/ai/shops", (route) => {
    const { names } = route.request().postDataJSON();
    expect(names).toEqual(["RAVI KUMAR"]);
    return route.fulfill({ json: [{ name: "RAVI KUMAR", category_id: gifts.id }] });
  });
  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles("e2e/sample-card-statement.pdf");
  await page.getByRole("button", { name: "Read statement" }).click();
  const suggestion = page.getByRole("button", { name: "Use Gifts & family for RAVI KUMAR" });
  await expect(suggestion).toBeVisible();
  await shot(page, "ai-import");

  await page.getByRole("button", { name: "Import 10 entries" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Choose what RAVI KUMAR");
  await suggestion.click();
  await expect(page.getByLabel("Category for RAVI KUMAR").locator(":checked")).toHaveText(
    "Gifts & family",
  );
  await expect(suggestion).toBeHidden();
  await page.getByRole("button", { name: "Import 10 entries" }).click();
  await expect(page).toHaveURL("/activity");
});

test("a review goes away once the figures it was about change", async ({ page }) => {
  await register(page);
  await addAccount(page, "Cash", "Wallet", "5000");
  await page.goto("/");
  const lunch = { amount: "120", choices: { Category: "Takeout & eating out" } };
  await addEntry(page, lunch);
  await turnOn(page);
  await page.route("**/api/v1/ai/review", (route) =>
    route.fulfill({
      json: {
        facts: [{ kind: "total", amount: 12000, previous: null, comment: "A calm month so far." }],
        tip: "Keep a list.",
      },
    }),
  );
  await page.goto("/spending");
  await page.getByRole("button", { name: /^Review / }).click();
  await expect(page.getByText("₹120 spent", { exact: true })).toBeVisible();
  await expect(page.getByText("A calm month so far.")).toBeVisible();
  await shot(page, "ai-review");
  await page.goto("/");
  await addEntry(page, lunch);
  await page.goto("/spending");
  await expect(page.getByRole("button", { name: /^Review / })).toBeVisible();
  await expect(page.getByText("A calm month so far.")).toBeHidden();
});
