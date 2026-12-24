import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

export type User = components["schemas"]["UserOut"];
export type ErrorBody = components["schemas"]["ErrorBody"];

/** Typed client for the backend. The header is the backend's CSRF check. */
export function createApiClient(baseUrl = "") {
  return createClient<paths>({
    baseUrl,
    credentials: "same-origin",
    headers: { "X-Budget-Client": "web" },
  });
}

export { currencyValues } from "./schema";
