"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Flame, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { useQueuedCheckIns, useSync } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { addDays, dayLabel, hourIn, todayIn } from "@/lib/dates";
import { localDb } from "@/lib/local-db";
import { meQuery, streakQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

const EVENING = 18;
const GRACE_DAYS = 7;

/** The last days with answers given on this device filled in, and a way to answer. */
function useStreakDays() {
  const { data: user } = useQuery(meQuery);
  const { data: streak } = useQuery(streakQuery);
  const waiting = useQueuedCheckIns();
  const sync = useSync();
  const timezone = user?.timezone ?? "Asia/Kolkata";
  const today = todayIn(timezone);
  const days = streak?.days.map((item) => {
    const answer = waiting.find(({ day }) => day === item.day);
    if (!answer || item.state === "ate_out") return item;
    return { ...item, state: answer.ateOut ? ("ate_out" as const) : ("clean" as const) };
  });

  const answer = async (day: string, ateOut: boolean) => {
    if (!user) return;
    try {
      await localDb.checkIns.put({ userId: user.id, day, ateOut });
      void sync();
    } catch {
      toast.error("Couldn't save that on this device. Try again.");
    }
  };
  return { streak, days, today, isEvening: hourIn(timezone) >= EVENING, answer };
}

/** Asks about yesterday if it was missed, and about today once it's evening. */
export function CheckInPrompt() {
  const { days, today, isEvening, answer } = useStreakDays();
  const yesterday = addDays(today, -1);
  const open = (day: string) => days?.some((d) => d.day === day && d.state === "unknown");
  const day = open(yesterday) ? yesterday : isEvening && open(today) ? today : undefined;

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {day && (
        <motion.section
          key={day}
          exit={{ opacity: 0, scale: 0.97 }}
          className="rounded-2xl border bg-card p-5"
        >
          <h2 className="font-medium">
            Did you eat out or order in {day === today ? "today" : "yesterday"}?
          </h2>
          <div className="mt-3 flex gap-3">
            <Button size="lg" className="flex-1" onClick={() => answer(day, false)}>
              No
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="flex-1"
              onClick={() => answer(day, true)}
            >
              Yes
            </Button>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

export function StreakPanel() {
  const { streak, days, today, answer } = useStreakDays();
  if (!streak || !days) return null;
  const oldest = addDays(today, -GRACE_DAYS);

  return (
    <section>
      <div className="flex items-center gap-4">
        <motion.span
          key={streak.current}
          initial={{ scale: 0.6 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 14 }}
          className={cn(
            "flex size-16 items-center justify-center rounded-full bg-muted text-muted-foreground",
            streak.current > 0 && "bg-warning/15 text-warning",
          )}
        >
          <Flame className="size-8" aria-hidden />
        </motion.span>
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">
            {streak.current} {streak.current === 1 ? "day" : "days"} without takeout
          </h2>
          <p className="text-muted-foreground">Best so far: {streak.best}</p>
        </div>
      </div>
      <ul className="mt-5 grid grid-cols-7 gap-2 sm:max-w-md">
        {days.map(({ day, state }) => {
          const canAnswer = state === "unknown" && day >= oldest && day < today;
          const label = `${dayLabel(day, today)}: ${{ clean: "no takeout", ate_out: "ate out", unknown: "not answered" }[state]}`;
          const mark = cn(
            "flex aspect-square w-full items-center justify-center rounded-xl text-sm tabular-nums",
            state === "clean" && "bg-primary text-primary-foreground",
            state === "ate_out" && "bg-destructive/15 text-destructive",
            state === "unknown" && "border border-dashed border-input text-muted-foreground",
          );
          return (
            <li key={day}>
              {canAnswer ? (
                <button
                  type="button"
                  aria-label={`${label}. Mark as no takeout`}
                  onClick={() => answer(day, false)}
                  className={cn(
                    mark,
                    "transition-colors outline-none hover:border-primary hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50",
                  )}
                >
                  {Number(day.slice(8))}
                </button>
              ) : (
                <span className={mark} role="img" aria-label={label}>
                  {state === "clean" ? (
                    <Check className="size-4" aria-hidden />
                  ) : state === "ate_out" ? (
                    <X className="size-4" aria-hidden />
                  ) : (
                    Number(day.slice(8))
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        A day counts once you say you didn&apos;t eat out. Tap a missed day to fill it in, up to a
        week back. Recording takeout on a day always breaks it.
      </p>
    </section>
  );
}
