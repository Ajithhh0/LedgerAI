"use client";

import type { Budget } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useQueued } from "@/components/sync";
import { useMoney } from "@/hooks/use-money";
import { shortDate, todayIn } from "@/lib/dates";
import { budgetQuery, meQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** What is left for today, counting entries that haven't reached the server yet. */
export function useToday(budget: Budget | undefined) {
  const { data: user } = useQuery(meQuery);
  const queued = useQueued();
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  if (!budget) return undefined;
  const waiting = queued
    .filter((item) => !item.error && item.change?.type !== "delete")
    .map((item) => (item.change?.type === "replace" ? item.change.entry : item.entry))
    .filter((entry) => entry.kind === "expense" && !entry.commitment_id)
    .filter((entry) => entry.occurred_on === today)
    .reduce((sum, entry) => sum + entry.amount, 0);
  // Saved from an earlier day: its share still holds, but not what was spent then.
  const outdated = budget.today !== today;
  const { daily, left_today, free } = budget.allowance;
  return {
    outdated,
    left: (outdated ? daily : left_today) - waiting,
    free: free - waiting,
  };
}

export function AllowanceCard() {
  const { data: budget } = useQuery(budgetQuery);
  const { money } = useMoney();
  const today = useToday(budget);
  if (!budget || !today) return null;

  const { allowance } = budget;
  const short = today.free < 0;
  const over = !short && today.left < 0;
  const label = short ? "You're short by" : over ? "Over today's limit by" : "Safe to spend today";
  const amount = short ? -today.free : Math.abs(today.left);
  const until = allowance.payday_late
    ? `${allowance.payday_name} is late, so this plans for a careful week.`
    : allowance.payday_name
      ? `until ${allowance.payday_name} on ${shortDate(allowance.until)}`
      : `until ${shortDate(allowance.until)}`;
  const parts: [string, number][] = [
    ["In bank and cash", allowance.held],
    ["Due on cards", -allowance.card_dues],
    ["Owed to people", -allowance.people_dues],
    ["Bills and EMIs before then", -allowance.bills],
    ["In piggy banks", -allowance.piggy_saved],
    ["Still planned for piggy banks", -allowance.piggy_planned],
    ["Safety buffer", -allowance.buffer],
  ];

  return (
    <section
      className={cn(
        "rounded-2xl bg-primary p-6 text-primary-foreground transition-colors duration-500",
        (short || over) && "bg-destructive text-white dark:text-black",
      )}
    >
      <h2>{label}</h2>
      <p className="mt-1 text-5xl font-semibold tracking-tight tabular-nums">{money(amount)}</p>
      <p className="mt-3 tabular-nums">
        {short
          ? `Your bills and dues come to more than you have ${until}.`
          : allowance.payday_late
            ? until
            : `${money(today.free)} has to last ${allowance.days} ${allowance.days === 1 ? "day" : "days"}, ${until}.`}
        {over && " Every rupee over comes out of the days ahead."}
      </p>
      {today.outdated && (
        <p className="mt-2">Worked out on {shortDate(budget.today)}. Connect to update it.</p>
      )}
      <details className="group mt-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg font-medium outline-none focus-visible:ring-3 focus-visible:ring-current/50 [&::-webkit-details-marker]:hidden">
          How this is worked out
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <dl className="space-y-1.5 pt-1 tabular-nums">
          {parts
            .filter(([, value], index) => index === 0 || value !== 0)
            .map(([name, value]) => (
              <div key={name} className="flex justify-between gap-4">
                <dt>{name}</dt>
                <dd>{money(value)}</dd>
              </div>
            ))}
          <div className="flex justify-between gap-4 border-t border-current/30 pt-1.5 font-medium">
            <dt>Free to spend</dt>
            <dd>{money(allowance.free)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Shared over {allowance.days} days</dt>
            <dd>{money(allowance.daily)} a day</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Spent today</dt>
            <dd>{money(allowance.spent_today)}</dd>
          </div>
        </dl>
      </details>
      {allowance.card_later > 0 && (
        <p className="mt-2">
          {money(allowance.card_later)} of card EMIs comes in later bills, so it isn&apos;t held
          back now.
        </p>
      )}
      {!allowance.payday_name && (
        <Link
          href="/budget"
          className="mt-1 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
        >
          Add your payday to make this exact
        </Link>
      )}
    </section>
  );
}
