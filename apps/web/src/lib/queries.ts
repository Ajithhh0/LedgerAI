import { infiniteQueryOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => unwrap(api.GET("/api/v1/auth/me")),
});

export const accountsQuery = queryOptions({
  queryKey: ["ledger", "accounts"],
  queryFn: () => unwrap(api.GET("/api/v1/accounts")),
});

export const summaryQuery = queryOptions({
  queryKey: ["ledger", "summary"],
  queryFn: () => unwrap(api.GET("/api/v1/summary")),
});

export const transactionsQuery = infiniteQueryOptions({
  queryKey: ["ledger", "transactions"],
  queryFn: ({ pageParam }) =>
    unwrap(api.GET("/api/v1/transactions", { params: { query: { cursor: pageParam } } })),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (page) => page.next_cursor ?? undefined,
});

export const categoriesQuery = queryOptions({
  queryKey: ["categories"],
  queryFn: () => unwrap(api.GET("/api/v1/categories")),
});

/** Any change to the ledger can move balances, totals and the list, so refresh them all. */
export const refreshLedger = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: ["ledger"] });
