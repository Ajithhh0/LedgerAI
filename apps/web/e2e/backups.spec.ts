import { expect, test } from "@playwright/test";
import { register } from "./helpers";

test.use({ serviceWorkers: "block" }); // so the answers below can be made up

test("settings say when the last backup was made, and warn when it's old", async ({ page }) => {
  await register(page);
  const answer = async (last_at: string | null) => {
    await page.unroute("**/api/v1/backup");
    await page.route("**/api/v1/backup", (route) => route.fulfill({ json: { last_at } }));
    await page.goto("/settings");
  };
  await answer(null);
  await expect(page.getByText(/^Nothing is backed up yet\. Start/)).toBeVisible();
  await answer(new Date().toISOString());
  await expect(page.getByText(/^Last backed up: Today, [\d:]+ [ap]m\.$/i)).toBeVisible();
  await answer(new Date(Date.now() - 5 * 86_400_000).toISOString());
  await expect(page.getByText(/^Last backed up: .* Start the app again/)).toBeVisible();
});
