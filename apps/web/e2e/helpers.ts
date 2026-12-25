import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = "a-long-test-password";

export async function register(page: Page) {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("Name").fill("Asha");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Asha" })).toBeVisible();
  return email;
}

export async function addAccount(page: Page, type: string, name: string, balance: string) {
  await page.goto("/accounts");
  await page.getByRole("button", { name: "Add bank, card or cash" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText(type, { exact: true }).click();
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel(/^(Balance now|Amount you owe now)$/).fill(balance);
  await sheet.getByRole("button", { name: "Add account" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name })).toBeVisible();
}

export async function addEntry(
  page: Page,
  { amount, choices, note }: { amount: string; choices: Record<string, string>; note?: string },
) {
  await page.getByRole("button", { name: "Add entry" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Amount").fill(amount);
  for (const [group, option] of Object.entries(choices)) {
    const choice = sheet.getByRole("group", { name: group, exact: true });
    await choice.getByText(option, { exact: true }).click();
  }
  if (note) await sheet.getByLabel("Note (optional)").fill(note);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
}
