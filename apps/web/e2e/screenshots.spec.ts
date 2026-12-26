import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD } from "./helpers";

// The pictures in the README, of someone made up. Run `pnpm screenshots`, with Ollama running.
test.skip(!process.env.SCREENSHOTS, "only for making the README's pictures");
test.setTimeout(120_000);

const rupees = (amount: number) => Math.round(amount * 100);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
/** A day some months from this one, as 2026-12-31. */
const on = (months: number, day: number) =>
  new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 + months, day))
    .toISOString()
    .slice(0, 10);

/** Day of the month, amount, category, note, and whether it went on the card. */
type Spent = [day: number, amount: number, category: string, note: string, onCard?: boolean];
const MONTH: Spent[] = [
  [1, 14000, "rent", "House rent"],
  [2, 1840, "groceries", "Fresh Mart"],
  [2, 60, "tea_snacks", "Corner Tea Stall"],
  [3, 3450, "emi", "Bike EMI"],
  [4, 500, "transport", "Metro card"],
  [5, 340, "takeout", "Biryani House"],
  [6, 649, "entertainment", "Cinema", true],
  [7, 45, "tea_snacks", "Corner Tea Stall"],
  [8, 920, "groceries", "Fresh Mart"],
  [9, 600, "fuel", "Fuel station", true],
  [10, 1899, "shopping", "Shoe Shop", true],
  [11, 410, "takeout", "Dosa Corner"],
  [12, 60, "tea_snacks", "Corner Tea Stall"],
  [13, 780, "health", "City Pharmacy"],
  [14, 280, "takeout", "Biryani House"],
  [15, 1120, "groceries", "Fresh Mart"],
  [16, 500, "transport", "Metro card"],
  [17, 75, "tea_snacks", "Corner Tea Stall"],
  [18, 1250, "gifts", "Birthday gift", true],
  [19, 360, "takeout", "Biryani House"],
  [20, 600, "fuel", "Fuel station", true],
  [22, 860, "groceries", "Fresh Mart"],
  [23, 60, "tea_snacks", "Corner Tea Stall"],
  [25, 230, "transport", "Auto"],
];

async function fill(page: Page) {
  const send = async (method: "post" | "put" | "patch", path: string, data: object) => {
    const headers = { "X-Budget-Client": "screenshots" };
    const answer = await page.request[method](`/api/v1${path}`, { data, headers });
    expect(answer.ok(), `${path}: ${await answer.text()}`).toBe(true);
  };
  await send("post", "/auth/register", {
    email: `${randomUUID()}@example.com`,
    password: PASSWORD,
    display_name: "Asha",
  });
  const list = await (await page.request.get("/api/v1/categories")).json();
  const category = Object.fromEntries(list.map((c: { key: string; id: string }) => [c.key, c.id]));

  const [bank, cash, card] = [randomUUID(), randomUUID(), randomUUID()];
  await send("post", "/accounts", { id: bank, kind: "bank", name: "Salary account", balance: 0 });
  await send("post", "/accounts", { id: cash, kind: "cash", name: "Wallet", balance: rupees(850) });
  await send("post", "/accounts", { id: card, kind: "card", name: "Rewards card", balance: 0 });
  const enter = (
    kind: string,
    amount: number,
    day: string,
    key: string,
    note: string,
    from = bank,
  ) =>
    send("post", "/transactions", {
      id: randomUUID(),
      kind,
      amount: rupees(amount),
      occurred_on: day,
      account_id: from,
      category_id: category[key],
      note,
    });
  // Last month cost a little more, so there is something to compare with.
  for (const [months, factor] of [
    [-1, 1.12],
    [0, 1],
  ]) {
    await enter("income", 52000, on(months, 1), "salary", "Salary");
    for (const [day, amount, key, note, onCard] of MONTH) {
      const when = on(months, day);
      const fixed = key === "rent" || key === "emi";
      if (when <= today)
        await enter(
          "expense",
          fixed ? amount : Math.round(amount * factor),
          when,
          key,
          note,
          onCard ? card : bank,
        );
    }
  }
  const plan = (kind: string, name: string, amount: number, due: string, key: string) =>
    send("post", "/commitments", {
      id: randomUUID(),
      kind,
      name,
      amount: rupees(amount),
      first_due_on: due,
      account_id: bank,
      category_id: category[key],
      ...(kind === "emi" && { installments: 14 }),
    });
  await plan("income", "Salary", 52000, on(1, 1), "salary");
  await plan("bill", "Internet", 799, on(0, 28), "bills");
  await plan("bill", "House rent", 14000, on(1, 2), "rent");
  await plan("emi", "Bike EMI", 3450, on(1, 3), "emi");
  for (const [key, amount] of [
    ["takeout", 1500],
    ["groceries", 6000],
    ["shopping", 2500],
    ["transport", 2000],
  ] as const)
    await send("put", `/limits/${category[key]}`, { id: randomUUID(), amount: rupees(amount) });

  for (const [name, target, saved] of [
    ["Emergency fund", 100000, 24000],
    ["Trip to Goa", 18000, 7500],
  ] as const) {
    const id = randomUUID();
    await send("post", "/piggy-banks", { id, name, target: rupees(target), monthly: rupees(3000) });
    await send("post", `/piggy-banks/${id}/moves`, { id: randomUUID(), amount: rupees(saved) });
  }
  await send("post", "/people", { id: randomUUID(), name: "Ravi", balance: rupees(420) });
  await send("post", "/people", { id: randomUUID(), name: "Meera", balance: rupees(-180) });
  await send("patch", "/auth/me", { ai_on: true });
}

test("pictures of the main pages", async ({ page }) => {
  const project = test.info().project.name;
  await fill(page);
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const name of project === "phone"
      ? ["spending", "budget", "savings", "split"]
      : ["today"]) {
      const path = name === "today" ? "/" : `/${name}`;
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      if (name === "spending") {
        const ask = page.getByRole("button", { name: /^Review / });
        if (await ask.isVisible()) await ask.click();
        await expect(page.getByText("The amounts are the app's.")).toBeVisible({ timeout: 60_000 });
      }
      await page.screenshot({
        path: `../../docs/${name}-${theme}.png`,
        animations: "disabled",
      });
    }
  }
});
