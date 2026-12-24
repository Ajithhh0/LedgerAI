import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "a-long-test-password";

async function register(page: Page) {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("Name").fill("Asha");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Asha" })).toBeVisible();
  return email;
}

test("visitors are sent to sign-in", async ({ page }) => {
  await page.goto("/budget");
  await expect(page).toHaveURL(/\/login$/);
});

test("register, browse, sign out, sign back in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const email = await register(page);

  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Activity", "Budget", "Savings", "Settings", "Today"]) {
    await nav.getByRole("link", { name }).click();
    await expect(nav.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    const heading = name === "Today" ? "Hello, Asha" : name;
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  }

  await nav.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Asha" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("currency change is saved", async ({ page }) => {
  await register(page);
  await page.goto("/settings");
  await expect(page.getByLabel("Currency")).toHaveValue("INR");
  await page.getByLabel("Currency").selectOption("USD");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Currency")).toHaveValue("USD");
});

test("a session ended elsewhere returns to sign-in without looping", async ({
  page,
  context,
  playwright,
  baseURL,
}) => {
  await register(page);
  // Revoke it from outside the browser, which still holds the now useless cookie.
  const cookie = (await context.cookies()).find(({ name }) => name === "budget_session");
  const outside = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: {
      Cookie: `budget_session=${cookie?.value}`,
      "X-Budget-Client": "test",
    },
  });
  expect((await outside.post("/api/v1/auth/logout")).status()).toBe(204);
  await outside.dispose();

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});
