import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { addAccount, addEntry, register } from "./helpers";

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  const project = test.info().project.name;
  await page.screenshot({ path: `${process.env.SHOTS}/${project}-${name}.png`, fullPage: true });
};

async function addPerson(page: Page, name: string) {
  await page.getByLabel("Name of someone to add").fill(name);
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
}

test("a scanned bill is split by who had what", async ({ page }) => {
  test.skip(process.platform !== "darwin", "scanning uses macOS");
  test.setTimeout(90_000);
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "10000");
  await page.goto("/split");
  await addPerson(page, "Ravi");
  await page.getByLabel("Scan a bill").setInputFiles(path.join(__dirname, "sample-bill.jpg"));

  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("The items read add up to the total on the bill.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(sheet.getByLabel("Total")).toHaveValue("1050");
  await expect(sheet.getByLabel("What was it?")).toHaveValue("SAMPLE KITCHEN");
  await expect(sheet.getByLabel("Price of Paneer Tikka")).toHaveValue("280");
  await sheet
    .getByRole("group", { name: "Who shared it" })
    .getByText("Ravi", { exact: true })
    .click();
  // I had the paneer and the soda, and we shared the naan. Ravi had the biryani.
  const had = (item: string, who: string) =>
    sheet
      .getByRole("group", { name: `Who had ${item}` })
      .getByText(who, { exact: true })
      .click();
  await had("Paneer Tikka", "You");
  await had("Lime Soda", "You");
  await had("Veg Biryani", "Ravi");
  await expect(sheet.getByText("₹50 of tax and charges is shared")).toBeVisible();
  const parts = sheet.getByRole("region", { name: "Each person's part" });
  await expect(parts).toContainText("You₹493.50");
  await expect(parts).toContainText("Ravi₹556.50");
  await shot(page, "scan");
  await sheet.getByText("Takeout & eating out", { exact: true }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: /^Ravi/ })).toContainText("₹556.50owes you");
  await shot(page, "split");

  await page.goto("/activity");
  const entry = page.getByRole("button", { name: /SAMPLE KITCHEN/ });
  await expect(entry).toContainText("Your part ₹493.50");
  await expect(entry).toContainText("₹1,050");

  // Ravi pays back.
  await page.goto("/split");
  await page.getByRole("button", { name: /^Ravi/ }).click();
  await expect(sheet.getByText("Ravi owes you ₹556.50")).toBeVisible();
  await shot(page, "person");
  await sheet.getByRole("button", { name: "Settle up" }).click();
  await expect(sheet.getByLabel("Amount")).toHaveValue("556.50");
  await expect(sheet.getByText("After this, you're settled up.")).toBeVisible();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /^Ravi/ })).toContainText("Settled up");
  await page.goto("/");
  await expect(page.getByText("₹9,506.50 in bank and cash")).toBeVisible();
});

test("what a friend paid is owed to them, and counts as spending", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "10000");
  await page.goto("/split");
  await addPerson(page, "Asha K");
  await page.getByRole("button", { name: "Enter by hand" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Total").fill("901");
  await sheet.getByRole("group", { name: "Who paid" }).getByText("Asha K", { exact: true }).click();
  await expect(sheet.getByText("You'll owe Asha K ₹450.50.")).toBeVisible();
  await sheet.getByText("Entertainment", { exact: true }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: /^Asha K/ })).toContainText("₹450.50you owe");
  await page.goto("/budget");
  const owed = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "What you owe" }) });
  await expect(owed).toContainText("Asha K₹450.50");

  await page.goto("/split");
  await page.getByRole("button", { name: /^Asha K/ }).click();
  await sheet.getByRole("button", { name: "Settle up" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /^Asha K/ })).toContainText("Settled up");
});

test("splitting a payment that is already there doesn't add it twice", async ({ page }) => {
  await register(page);
  await addAccount(page, "Bank account", "Federal Bank", "10000");
  await page.goto("/activity");
  await addEntry(page, {
    amount: "600",
    choices: { Category: "Takeout & eating out" },
    note: "Canteen",
  });
  await expect(page.getByText("1 waiting to sync.")).toBeHidden();
  await page.goto("/split");
  await addPerson(page, "Ravi");
  await page.getByRole("button", { name: "Enter by hand" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Total").fill("600");
  await expect(sheet.getByText(/Split the ₹600 to Canteen you already have/)).toBeVisible();
  await sheet
    .getByRole("group", { name: "Who shared it" })
    .getByText("Ravi", { exact: true })
    .click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /^Ravi/ })).toContainText("₹300owes you");

  // Changing it later opens the same form with the same parts.
  await page.goto("/activity");
  await expect(page.getByRole("button", { name: /Canteen/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Canteen/ })).toContainText("Your part ₹300");
  await page.getByRole("button", { name: /Canteen/ }).click();
  await expect(sheet.getByRole("heading", { name: "Split a bill" })).toBeVisible();
  await sheet.getByLabel("Ravi", { exact: true }).last().fill("100");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("The amounts come to ₹400, not ₹600.");
  await sheet.getByRole("textbox", { name: "You", exact: true }).fill("500");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /Canteen/ })).toContainText("Your part ₹500");
  await page.goto("/");
  await expect(page.getByText("₹9,400 in bank and cash")).toBeVisible();
});
