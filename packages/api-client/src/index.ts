import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

type Schemas = components["schemas"];
export type User = Schemas["UserOut"];
export type ErrorBody = Schemas["ErrorBody"];
export type Account = Schemas["AccountOut"];
export type MoneyKind = Schemas["MoneyKind"];
export type Category = Schemas["CategoryOut"];
export type Transaction = Schemas["TransactionOut"];
export type TransactionInput = Schemas["TransactionIn"];
export type MonthSummary = Schemas["MonthSummary"];

/** A sleeping or unreachable server never answers, so give up rather than hang. */
const TIMEOUT_MS = 10_000;

/** Typed client for the backend. The header is the backend's CSRF check. */
export function createApiClient(baseUrl = "") {
  return createClient<paths>({
    baseUrl,
    credentials: "same-origin",
    headers: { "X-Budget-Client": "web" },
    fetch: (request) => fetch(request, { signal: AbortSignal.timeout(TIMEOUT_MS) }),
  });
}

export { currencyValues } from "./schema";
