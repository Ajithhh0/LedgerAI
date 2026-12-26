import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

type Schemas = components["schemas"];
export type User = Schemas["UserOut"];
export type ErrorBody = Schemas["ErrorBody"];
export type Account = Schemas["AccountOut"];
export type MoneyKind = Schemas["MoneyKind"];
export type Person = Schemas["PersonOut"];
export type ScannedBill = Schemas["ScanOut"];
export type Category = Schemas["CategoryOut"];
export type Transaction = Schemas["TransactionOut"];
export type TransactionInput = Schemas["TransactionIn"];
export type Budget = Schemas["BudgetOut"];
export type Due = Schemas["DueOut"];
export type Limit = Schemas["LimitOut"];
export type Commitment = Schemas["CommitmentOut"];
export type CommitmentKind = Schemas["CommitmentKind"];
export type CommitmentDetails = Schemas["CommitmentDetails"];
export type CardLoan = Schemas["CardLoanOut"];
export type CardBill = Schemas["CardBillOut"];
export type StatementPreview = Schemas["PreviewOut"];
export type StatementLine = Schemas["LineOut"];
export type Streak = Schemas["StreakOut"];
export type PiggyBank = Schemas["PiggyOut"];
export type MoveSource = Schemas["MoveSource"];
export type CardBillInput = Schemas["CardBillIn"];
export type Forecast = Schemas["ForecastOut"];
export type AiReview = Schemas["ReviewOut"];
export type AiFact = Schemas["Fact"];
export type Spending = Schemas["SpendingOut"];
export type MonthSummary = Schemas["MonthSummary"];

/** A sleeping or unreachable server never answers, so give up rather than hang. */
const TIMEOUT_MS = 10_000;
/** Scans and the AI are slow, above all the first time, when the server has to load them. */
const SLOW_TIMEOUT_MS = 60_000;
const SLOW = /\/(bills\/scan|ai\/shops|ai\/review)$/;

/** Typed client for the backend. The header is the backend's CSRF check. */
export function createApiClient(baseUrl = "") {
  return createClient<paths>({
    baseUrl,
    credentials: "same-origin",
    headers: { "X-Budget-Client": "web" },
    fetch: (request) => {
      const patience = SLOW.test(request.url) ? SLOW_TIMEOUT_MS : TIMEOUT_MS;
      return fetch(request, { signal: AbortSignal.timeout(patience) });
    },
  });
}

export { currencyValues } from "./schema";
