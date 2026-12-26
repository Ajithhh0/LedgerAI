"use client";

import type { Transaction, TransactionInput } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, Flame, X } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { EntryRow } from "@/components/entry-row";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueued } from "@/components/sync";
import { useMoney } from "@/hooks/use-money";
import { dayLabel, daysBetween, todayIn, weekdayLetter } from "@/lib/dates";
import type { QueuedEntry } from "@/lib/local-db";
import { categoriesQuery, meQuery, streakQuery } from "@/lib/queries";
import { ownPart } from "@/lib/split";
import { cn } from "@/lib/utils";

const count = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;

/** The streak, with takeout still waiting on this device counted too. */
function useStreak() {
  const { data: user } = useQuery(meQuery);
  const { data: streak } = useQuery(streakQuery);
  const { data: categories } = useQuery(categoriesQuery);
  const queued = useQueued();
  if (!streak) return null;
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  const takeout = categories?.find(({ key }) => key === "takeout")?.id;
  const waiting = queued
    .filter(({ change, error }) => change?.type !== "delete" && !error)
    .map((item) => ({
      entry: item.change?.type === "replace" ? item.change.entry : item.entry,
      queued: item,
    }))
    .filter(({ entry }) => entry.kind === "expense" && entry.category_id === takeout);

  let { current, last_takeout_on: last } = streak;
  for (const { entry } of waiting) {
    const day = entry.occurred_on;
    if (day > today) continue;
    current = Math.min(current, Math.max(0, daysBetween(day, today) - 1));
    if (!last || day > last) last = day;
  }
  const days = streak.days.map((item) => {
    const added = waiting.filter(({ entry }) => entry.occurred_on === item.day);
    const entries: { entry: Transaction | TransactionInput; queued?: QueuedEntry }[] = [
      ...added,
      ...item.entries.map((entry) => ({ entry })),
    ];
    return { ...item, state: added.length ? ("takeout" as const) : item.state, entries };
  });
  return { current, best: streak.best, last, days, today };
}

/** One line for the Today page. */
export function StreakLine() {
  const streak = useStreak();
  // Holds its place, so nothing below moves under a finger when it arrives.
  if (!streak) return <Skeleton className="h-16 w-full rounded-2xl" />;
  return (
    <Link
      href="/savings"
      className="group flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-5 py-4 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Flame
        className={cn("size-5 text-muted-foreground", streak.current > 0 && "text-warning")}
        aria-hidden
      />
      <span className="flex-1">
        <span className="font-medium">{count(streak.current)}</span> without takeout
      </span>
      <ChevronRight
        className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </Link>
  );
}

const STATES = {
  clean: { text: "no takeout", look: "bg-primary text-primary-foreground" },
  takeout: { text: "takeout", look: "bg-destructive/15 text-destructive" },
  so_far: { text: "none so far", look: "border border-primary text-primary" },
  no_data: {
    text: "before your first entry",
    look: "border border-dashed border-input text-muted-foreground",
  },
};

export function StreakPanel() {
  const streak = useStreak();
  const { money } = useMoney();
  const [picked, setPicked] = useState<string>();
  if (!streak) return <Skeleton className="h-96 w-full rounded-2xl" />;
  const { current, best, last, days, today } = streak;
  const broken = days.filter(({ state }) => state === "takeout");
  const shown = broken.find(({ day }) => day === picked) ?? broken.at(-1);
  const spent = shown?.entries.reduce((sum, { entry }) => sum + ownPart(entry), 0) ?? 0;

  return (
    <section>
      <div className="flex items-center gap-4">
        <motion.span
          key={current}
          initial={{ scale: 0.6 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 14 }}
          className={cn(
            "flex size-16 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground",
            current > 0 && "bg-warning/15 text-warning",
          )}
        >
          <Flame className="size-8" aria-hidden />
        </motion.span>
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">
            {count(current)} without takeout
          </h2>
          <p className="text-muted-foreground">
            {last ? `Last takeout: ${dayLabel(last, today)}. ` : ""}Best: {count(best)}.
          </p>
        </div>
      </div>
      <p className="mt-4 max-w-prose text-muted-foreground">
        Counted from your entries. Each full day with nothing under Takeout &amp; eating out adds
        one, and takeout starts it again from 0. Tea and snacks are fine.
      </p>
      <ul className="mt-5 grid grid-cols-7 gap-2 sm:max-w-md">
        {days.map(({ day, state }) => {
          const label = `${dayLabel(day, today)}: ${STATES[state].text}`;
          const mark = cn(
            "flex aspect-square w-full flex-col items-center justify-center rounded-xl text-sm tabular-nums",
            STATES[state].look,
          );
          const content = (
            <>
              {Number(day.slice(8))}
              {state === "clean" && <Check className="size-3.5" aria-hidden />}
              {state === "takeout" && <X className="size-3.5" aria-hidden />}
            </>
          );
          return (
            <li key={day}>
              <span className="mb-1 block text-center text-xs text-muted-foreground" aria-hidden>
                {weekdayLetter(day)}
              </span>
              {state === "takeout" ? (
                <button
                  type="button"
                  aria-label={`${label}. Show what it was`}
                  aria-pressed={day === shown?.day}
                  onClick={() => setPicked(day)}
                  className={cn(
                    mark,
                    "transition-shadow outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-destructive",
                  )}
                >
                  {content}
                </button>
              ) : (
                <span className={mark} role="img" aria-label={label}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {shown && (
        <div className="mt-6 sm:max-w-md">
          <h3 className="flex justify-between gap-4 font-medium">
            Takeout, {dayLabel(shown.day, today)}
            <span className="tabular-nums">{money(spent)}</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            Not really takeout? Tap it and change the category, and the streak corrects itself.
          </p>
          <div className="mt-1">
            {shown.entries.map(({ entry, queued }) => (
              <EntryRow key={entry.id} entry={entry} queued={queued} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
