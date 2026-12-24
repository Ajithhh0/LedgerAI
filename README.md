# Budget Planner

A strict monthly budget planner you host yourself. Early development: sign-in and the app
shell work; accounts, budgets and statement import are being built.

## Run it

You need Docker, Node 22 or newer, [pnpm](https://pnpm.io) and [uv](https://docs.astral.sh/uv/).

```sh
pnpm run setup   # install everything, start Postgres, create the tables
pnpm dev         # web on http://localhost:3000, API on http://127.0.0.1:8000
```

API docs: http://127.0.0.1:8000/api/v1/docs. Settings: `apps/api/.env.example`.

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
# Budget-Tracker-
