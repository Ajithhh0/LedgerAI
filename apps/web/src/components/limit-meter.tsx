"use client";

import type { Limit } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { createElement } from "react";
import { categoryIcon } from "@/components/icons";
import { useMoney } from "@/hooks/use-money";
import { categoriesQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

const BAR: Record<Limit["level"], string> = {
  ok: "bg-primary",
  watch: "bg-warning",
  warning: "bg-warning",
  over: "bg-destructive",
};

/** One category against its monthly limit. The words carry the level, not only the colour. */
export function LimitMeter({ limit }: { limit: Limit }) {
  const { data: categories } = useQuery(categoriesQuery);
  const { money } = useMoney();
  const category = categories?.find(({ id }) => id === limit.category_id);
  const left = limit.amount - limit.spent;
  const status = {
    ok: `${money(left)} left, about ${money(limit.per_day)} a day`,
    watch: `Slow down: ${money(left)} left, about ${money(limit.per_day)} a day`,
    warning: left
      ? `Almost gone: only ${money(left)} left`
      : "All used up. Nothing left this month",
    over: `${money(-left)} over. Stop until next month`,
  }[limit.level];

  return (
    <div className="w-full text-left">
      <p className="flex items-center gap-2">
        {createElement(categoryIcon(category?.key), {
          className: "size-4 text-muted-foreground",
          "aria-hidden": true,
        })}
        <span className="flex-1 font-medium">{category?.name}</span>
        <span className="tabular-nums">
          {money(limit.spent)}{" "}
          <span className="text-muted-foreground">of {money(limit.amount)}</span>
        </span>
      </p>
      <div className="my-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
        <motion.div
          className={cn("h-full origin-left rounded-full", BAR[limit.level])}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: Math.max(0, Math.min(1, limit.spent / limit.amount)) }}
          transition={{ type: "spring", stiffness: 120, damping: 22 }}
        />
      </div>
      <p
        className={cn(
          "text-sm text-muted-foreground",
          (limit.level === "watch" || limit.level === "warning") && "font-medium text-warning",
          limit.level === "over" && "font-medium text-destructive",
        )}
      >
        {status}
      </p>
    </div>
  );
}
