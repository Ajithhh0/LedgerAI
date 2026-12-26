import { defineConfig, devices } from "@playwright/test";

// Own ports and the test database, so a running dev server and real data are untouched.
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql+psycopg://budget:budget@127.0.0.1:5433/budget_test";

// Tests an app that is already running, such as the server package. Never one with real data.
const SERVER = process.env.E2E_SERVER;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: SERVER ?? "http://localhost:3100",
    trace: "retain-on-failure",
    // Clicks during a page animation are dropped, and tests click faster than people.
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    { name: "phone", use: devices["iPhone 15"] },
    { name: "tablet", use: devices["Galaxy Tab S9"] },
    { name: "desktop", use: devices["Desktop Chrome"] },
  ],
  webServer: SERVER
    ? undefined
    : [
        {
          command:
            "uv run alembic upgrade head && uv run uvicorn budget_api.main:app --host 127.0.0.1 --port 8100",
          cwd: "../api",
          // Nothing listens at the AI's address, so tests never wait for a real model.
          env: {
            BUDGET_DATABASE_URL: DATABASE_URL,
            BUDGET_AI_URL: process.env.E2E_AI_URL ?? "http://127.0.0.1:9",
          },
          url: "http://127.0.0.1:8100/api/v1/health",
        },
        {
          command: "pnpm build && pnpm start --port 3100",
          env: { API_URL: "http://127.0.0.1:8100", NEXT_DIST_DIR: ".next-e2e" },
          url: "http://localhost:3100/login",
          timeout: 180_000,
        },
      ],
});
