"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ReceiptText } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { EntryRow, QueuedRows } from "@/components/entry-row";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dayLabel, todayIn } from "@/lib/dates";
import { meQuery, transactionsQuery } from "@/lib/queries";

export function ActivityList() {
  const { data: user } = useQuery(meQuery);
  const { data, error, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useInfiniteQuery(transactionsQuery);
  const queued = useQueued();
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const days = Map.groupBy(items, (item) => item.occurred_on);

  if (!data && !error) return <Skeleton className="h-40 w-full rounded-2xl" />;
  return (
    <div className="space-y-8">
      {queued.length > 0 && (
        <section>
          <h2 className="mb-1 text-sm font-medium text-muted-foreground">Waiting to sync</h2>
          <QueuedRows items={queued} />
        </section>
      )}
      {[...days].map(([day, entries]) => (
        <section key={day}>
          <h2 className="mb-1 text-sm font-medium text-muted-foreground">{dayLabel(day, today)}</h2>
          {entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} />
          ))}
        </section>
      ))}
      {error && (
        <p role="alert" className="text-muted-foreground">
          {data ? "Showing what was last loaded. " : ""}
          {error.message}
        </p>
      )}
      {data && !items.length && !queued.length && (
        <EmptyState icon={ReceiptText} title="Nothing recorded yet">
          Everything you spend, receive or move between accounts is listed here.
        </EmptyState>
      )}
      {hasNextPage && (
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => fetchNextPage()}
          disabled={isFetchingNextPage}
        >
          {isFetchingNextPage ? "Loading…" : "Show older"}
        </Button>
      )}
    </div>
  );
}
