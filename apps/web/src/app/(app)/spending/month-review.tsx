"use client";

import type { AiFact } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { addMonths } from "@/lib/chart";
import { monthLabel } from "@/lib/dates";

/** The figures come from the app. Only the comments under them are the AI's. */
export function MonthReview({
  month,
  figures,
  isNow,
  categoryName,
}: {
  month: string;
  /** Changes whenever the month's figures do, so an old review is never shown beside new ones. */
  figures: string;
  isNow: boolean;
  categoryName: (id: string) => string | undefined;
}) {
  const { money } = useMoney();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["ai", "review", month, figures],
    queryFn: () => unwrap(api.POST("/api/v1/ai/review", { body: { month } })),
    enabled: false, // only when asked: it takes a while
    retry: false,
  });

  const say = (fact: AiFact) => {
    const spent = money(fact.amount);
    const before = monthLabel(addMonths(month, -1));
    const change = fact.previous == null ? 0 : fact.amount - fact.previous;
    const compared =
      change &&
      `, ${money(Math.abs(change))} ${change > 0 ? "more" : "less"} than ${before}${isNow ? " by this day" : ""}`;
    const category = (fact.category_id && categoryName(fact.category_id)) || "A category";
    if (fact.kind === "total") return `${spent} spent${compared || ""}`;
    if (fact.kind === "category")
      return `Most everyday spending: ${category}, ${spent}${compared || ""}`;
    if (fact.kind === "place") return `${fact.place}, ${fact.times} times: ${spent}`;
    return `Over budget: ${category}, ${spent} of ${money(fact.limit ?? 0)}`;
  };

  return (
    <section aria-busy={isFetching}>
      <h2 className="text-xl font-semibold tracking-tight">Review</h2>
      {data && !isFetching ? (
        <div className="mt-4 max-w-prose rounded-2xl border bg-card p-5">
          <ul className="space-y-4">
            {data.facts.map((fact) => (
              <li key={fact.kind}>
                <p className="font-medium">{say(fact)}</p>
                {fact.comment && <p className="mt-0.5 text-muted-foreground">{fact.comment}</p>}
              </li>
            ))}
          </ul>
          {data.tip && (
            <p className="mt-4 border-t pt-4">
              <span className="font-medium">Try this:</span> {data.tip}
            </p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            The amounts are the app&apos;s. The comments are from the AI, which can be wrong.
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <Button variant="outline" size="lg" disabled={isFetching} onClick={() => void refetch()}>
            <Sparkles aria-hidden />
            {isFetching ? "Reading your month…" : `Review ${monthLabel(month)}`}
          </Button>
          {error && !isFetching && (
            <p role="alert" className="text-destructive">
              {error.message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
