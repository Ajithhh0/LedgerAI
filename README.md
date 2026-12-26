# LedgerAI

[![CI](https://github.com/Ajithhh0/Budget-Tracker-/actions/workflows/ci.yml/badge.svg)](https://github.com/Ajithhh0/Budget-Tracker-/actions/workflows/ci.yml)

A strict budget planner you host yourself. It sets aside your bills, EMIs and card dues first, then
tells you what is safe to spend today.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/today-dark.png">
  <img src="docs/today-light.png" alt="The Today page: ₹1,497 is safe to spend today, with 6 days until payday" width="100%">
</picture>

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/spending-dark.png">
  <img src="docs/spending-light.png" alt="A month of spending, with a review of what stands out" width="24%">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/budget-dark.png">
  <img src="docs/budget-light.png" alt="Safe to spend, and everything that is owed" width="24%">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/savings-dark.png">
  <img src="docs/savings-light.png" alt="Days without takeout, counted from the entries" width="24%">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/split-dark.png">
  <img src="docs/split-light.png" alt="Bills shared with friends, and who owes whom" width="24%">
</picture>
</p>

<sub>Everyone and every amount in these pictures is made up.</sub>

## What it does

- **Safe to spend today.** Overspend today and every day until payday gets less.
- **Budgets that hold.** Raising one takes a written reason and a 24-hour wait.
- **Reads your statements.** Federal Bank, SBI Card and ICICI credit card PDFs, refused unless every
  line adds up to the bank's own totals.
- **Bills, EMIs and loans** in one place, with what you owe in all and a savings forecast.
- **Splits a bill from a photo**, and keeps track of who owes whom.
- **Works offline on your phone.** Entries sync when it can reach the app again.
- **Optional AI that costs nothing.** A local model suggests categories and comments on your month.
  It never works out an amount.
- **Private.** Statements, photos and entries stay on your own computer or server.

Amounts are in Indian rupees unless you choose another currency. Statements are only read in rupees.

## How it's built

| Part | Made with |
| --- | --- |
| Web app | Next.js, React, TypeScript, Tailwind, TanStack Query, Dexie for offline entries |
| API | FastAPI, SQLAlchemy, Alembic, Python with strict type checks |
| Data | Postgres, with double-entry accounting enforced by the database |
| Reading bills | Apple Vision on a Mac, Tesseract elsewhere |
| AI | Ollama, with answers limited to a fixed list or checked before they are shown |
| Tests | pytest and Hypothesis, and Playwright on phone, tablet and desktop, run on every push |

## Run it

You need Docker, Node 22 or newer, [pnpm](https://pnpm.io) and [uv](https://docs.astral.sh/uv/).

```sh
pnpm run setup   # install everything, start Postgres, create the tables
pnpm dev         # web on http://localhost:3000, API on http://127.0.0.1:8000
```

API docs: http://127.0.0.1:8000/api/v1/docs. Settings: `apps/api/.env.example`.

Forgot your password? Run `pnpm reset-password` on the computer that hosts the app.

## Use it on your phone

The app stays on your computer, and your phone reaches it privately through
[Tailscale](https://tailscale.com), which is free for personal use.

1. Install Tailscale on both devices and sign in with the same account.
2. Turn on **HTTPS Certificates** on the [DNS page](https://login.tailscale.com/admin/dns).
3. Run `pnpm phone:connect` once. It prints the address, which only your devices can open.
4. Run `pnpm phone` (instead of `pnpm dev`) whenever you want the app available.
5. Open the address on the phone. On iPhone, use Safari: Share, then Add to Home Screen.

Entries made while the computer or Tailscale is off are kept on the phone. They sync the next
time the app is open and can reach the computer. `tailscale serve reset` undoes step 3.

## Backups

While the database runs, it is backed up once a day to `~/budget-planner-backups`, and each time
`pnpm phone` starts, before any update. Every file is read back in full before it counts. The last
14 days that have one are kept, and one a month for a year. Settings shows when the last was made.

```sh
pnpm db:backup                 # make one now
pnpm db:restore                # list them
pnpm db:restore <file>         # go back to one; stop the app first
```

Restoring saves the current data first. Set `BUDGET_BACKUP_DIR` in your shell to use another folder.
The files aren't encrypted, and they are on the same computer, so keep a copy somewhere else too.

## Run it on a server

This keeps the app on without your computer. Any Linux server with
[Docker](https://docs.docker.com/engine/install/) will do. Running it takes about 200 MB of
memory when idle; building it needs more.

```sh
./server.sh start            # build and start everything; run it again after an update
./server.sh status           # or: logs, stop, backup, reset-password
./server.sh restore <file>   # bring data over: put a backup in backups/ first
```

Is the server too small to build it? Build it on your own computer and send it over, first time and
for every update: `./deploy.sh ubuntu@<address>`. A server with 1 GB of memory can run it.

The first start makes `.env.server` with a new database password. Everything restarts by itself
after a crash or a reboot. Backups are made daily and before each start, in `backups/`.

New accounts are off. To make yours, set `REGISTRATION_OPEN=true` in `.env.server`, start again,
sign up, then set it back to `false` and start once more.

The app listens only on the server itself. To open it on your phone without a VPN, install Tailscale
on the server and run `sudo tailscale funnel --bg 3000`, which gives it a public HTTPS address.
Anyone can then reach the sign-in page, so use a long password that you use nowhere else.

## How money is stored

- Every entry is double-entry and adds up to zero, so paying a card bill is never counted as
  spending again. The database rejects anything unbalanced.
- Entries are never changed or deleted. An edit posts a reversal and a new entry.
- Amounts are whole paise. Balances and totals are always calculated from the entries.
- Each entry has an id chosen by the device, so sending it twice records it once.

## How the budget is worked out

- **Safe to spend today** is what you hold, minus card dues, bills and EMIs due before payday,
  piggy banks and your safety buffer, shared over the days until payday. Overspend today and
  every day left gets less.
- **Budgets** warn at 70% and 90%, and before an entry goes over. Lowering one is instant.
  Raising or removing one needs a written reason and takes effect after 24 hours.
- **What you owe** adds up cards and loans, what is due before payday, and what goes out monthly.
- **Card bills** come from imported statements or are typed in. A statement replaces the typed one.
- **The streak** counts full days with no takeout among your entries. Nothing to answer; tea and
  snacks don't break it.
- **Piggy banks** set money aside inside your own accounts. Nothing is moved at your bank.

## Splitting bills

Take a photo of a bill, say who had what, and the app keeps track of who owes whom. Tax and
discounts are shared in proportion. Only your own part counts as spending, and what you owe people
is held back from what's safe to spend. Payments already in your entries can be split instead of
added again, and lines on a bank statement can settle up with someone.

Bills are read on the computer running the server: by macOS on a Mac, by Tesseract elsewhere
(`apt install tesseract-ocr`; the server package includes it). Photos aren't stored or sent anywhere.
If the prices read don't come to the printed total, the app says so.

## Seeing where money goes

Spending shows a month day by day, by category, by shop and against the month before. Shops that a
statement lists only as a code can be given a name. Money that came back into a spending category is
pointed out, because it often means a wrong category.

## Importing statements

Upload the PDF under Activity. It is read in memory and never stored, and neither is its password.
The import is refused unless every line adds up to the bank's own totals. Lines already imported or
typed in by hand are recognised. EMI installments on a card are not counted as spending twice.

Entries are reviewed shop by shop, and your answers are remembered for the next statement. Being
paid back by a friend lowers what you spent instead of counting as income.

To add a bank, write a parser in `apps/api/src/budget_api/statements/parsers` and list it in
`reader.py`. Use made-up statements in tests. Keep real ones in `private/`, which git ignores.

## AI help

Optional, and off until you turn it on under Settings. It uses [Ollama](https://ollama.com), so the
model runs on your own computer and costs nothing:

```sh
ollama pull llama3.1:8b
```

- **Importing:** for shops the app can't place, it suggests a category. Nothing is used until you tap
  it. Payment codes such as `paytm-1234567` are never asked about.
- **Spending:** it comments on what stands out in a month. The app works out and shows every amount;
  a comment with a figure in it is thrown away.

`BUDGET_AI_MODEL` picks another model and `BUDGET_AI_URL` another computer. On a server these are
`AI_MODEL` and `AI_URL` in `.env.server`. An 8B model needs about 6 GB of free memory.

## Layout

- `apps/api`: FastAPI, SQLAlchemy, Alembic, Postgres
- `apps/web`: Next.js, TypeScript, Tailwind, shadcn/ui
- `packages/api-client`: TypeScript client generated from the API. Run `pnpm generate` after
  changing a route or schema; CI fails if you forget.

## Check it

```sh
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter web exec playwright install chromium webkit   # first time only
pnpm --filter web e2e
```

Tests use a separate `budget_test` database and never touch your data.

`pnpm screenshots` makes the pictures above again, using made-up data and a running Ollama.

## Licence

[MIT](LICENSE)
