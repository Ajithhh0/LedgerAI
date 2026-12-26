import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  type QueryClient,
} from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => unwrap(api.GET("/api/v1/auth/me")),
});

export const accountsQuery = queryOptions({
  queryKey: ["ledger", "accounts"],
  queryFn: () => unwrap(api.GET("/api/v1/accounts")),
});

export const spendingQuery = (month?: string, categoryId?: string) =>
  queryOptions({
    queryKey: ["ledger", "spending", month ?? "now", categoryId ?? "all"],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/spending", { params: { query: { month, category_id: categoryId } } }),
      ),
    // Another month or category: keep the charts in place until the new ones arrive.
    placeholderData: keepPreviousData,
  });

export const backupQuery = queryOptions({
  queryKey: ["backup"],
  queryFn: () => unwrap(api.GET("/api/v1/backup")),
});

export const assistantQuery = queryOptions({
  queryKey: ["ai", "status"],
  queryFn: () => unwrap(api.GET("/api/v1/ai")),
});

export const forecastQuery = queryOptions({
  queryKey: ["ledger", "forecast"],
  queryFn: () => unwrap(api.GET("/api/v1/forecast")),
});

export const placeNamesQuery = queryOptions({
  queryKey: ["ledger", "place-names"],
  queryFn: () => unwrap(api.GET("/api/v1/place-names")),
});

export const peopleQuery = queryOptions({
  queryKey: ["ledger", "people"],
  queryFn: () => unwrap(api.GET("/api/v1/people")),
});

/** Bills shared with one person and money paid either way, newest first. */
export const personHistoryQuery = (personId: string) =>
  queryOptions({
    queryKey: ["ledger", "people", personId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/transactions", { params: { query: { person_id: personId, limit: 50 } } }),
      ),
  });

export const summaryQuery = queryOptions({
  queryKey: ["ledger", "summary"],
  queryFn: () => unwrap(api.GET("/api/v1/summary")),
});

export const budgetQuery = queryOptions({
  queryKey: ["ledger", "budget"],
  queryFn: () => unwrap(api.GET("/api/v1/budget")),
});

export const commitmentsQuery = queryOptions({
  queryKey: ["ledger", "commitments"],
  queryFn: () => unwrap(api.GET("/api/v1/commitments")),
});

export const cardLoansQuery = queryOptions({
  queryKey: ["ledger", "card-loans"],
  queryFn: () => unwrap(api.GET("/api/v1/card-loans")),
});

export const streakQuery = queryOptions({
  queryKey: ["ledger", "streak"],
  queryFn: () => unwrap(api.GET("/api/v1/streak")),
});

export const piggyBanksQuery = queryOptions({
  queryKey: ["ledger", "piggy-banks"],
  queryFn: () => unwrap(api.GET("/api/v1/piggy-banks")),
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
