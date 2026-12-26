"use client";

import { useQuery } from "@tanstack/react-query";
import { ChartColumn, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { createElement, useState, type FormEvent, type ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntryRow } from "@/components/entry-row";
import { FormActions, TextField } from "@/components/form";
import { categoryIcon } from "@/components/icons";
import { NativeSelect } from "@/components/native-select";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { useSheet } from "@/hooks/use-sheet";
import { api, unwrap } from "@/lib/api";
import { addMonths } from "@/lib/chart";
import { dayLabel, monthAndYear, monthLabel, shortDate, todayIn } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { categoriesQuery, meQuery, placeNamesQuery, spendingQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { Columns } from "./columns";
import { MonthReview } from "./month-review";

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {hint && <p className="mt-1 max-w-prose text-muted-foreground">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** One row of a ranked list, with a bar against the largest. */
function Bar({
  name,
  detail,
  amount,
  share,
}: {
  name: ReactNode;
  detail?: string;
  amount: string;
  share: number;
}) {
  return (
    <span className="block w-full text-left">
      <span className="flex items-center justify-between gap-4">
        <span className="flex min-w-0 items-center gap-2">{name}</span>
        <span className="font-medium tabular-nums">{amount}</span>
      </span>
      <span className="mt-1.5 block h-2" aria-hidden>
        <span
          style={{ width: `${Math.max(0.5, share * 100)}%` }}
          className="block h-full rounded-r-[4px] bg-primary transition-[width] duration-300 motion-reduce:transition-none"
        />
      </span>
      {detail && <span className="mt-1 block text-sm text-muted-foreground">{detail}</span>}
    </span>
  );
}

const rowButton =
  "-mx-3 block w-[calc(100%+1.5rem)] rounded-xl px-3 py-2.5 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50";

function PlaceForm({ note, name, onDone }: { note: string; name: string; onDone: () => void }) {
  const [text, setText] = useState(name);
  const save = useLedgerMutation(
    () => unwrap(api.PUT("/api/v1/place-names", { body: { note, name: text } })),
    { done: "Name saved", onDone },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-6">
      <TextField
        id="place-name"
        label="What do you call it?"
        value={text}
        onValue={setText}
        placeholder="Office canteen"
        maxLength={60}
        hint={`Your statement calls it ${note}.`}
        required
      />
      <FormActions error={save.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </FormActions>
    </form>
  );
}

export function SpendingCharts() {
  const { money, currency } = useMoney();
  const unit = 10 ** currencyDigits(currency);
  const whole = (minor: number) => Math.round(minor / unit) * unit;
  const { data: user } = useQuery(meQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: placeNames = [] } = useQuery(placeNamesQuery);
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [categoryId, setCategoryId] = useState("");
  const { data, error, isPlaceholderData } = useQuery(
    spendingQuery(month, categoryId || undefined),
  );
  const naming = useSheet<{ note: string; name: string }>();

  if (!data) {
    return error ? (
      <p role="alert">{error.message}</p>
    ) : (
      <Skeleton className="h-64 w-full rounded-2xl" />
    );
  }
  if (!data.since) {
    return (
      <EmptyState icon={ChartColumn} title="Nothing to show yet">
        Add what you spend or import a statement, and this shows where it goes.
      </EmptyState>
    );
  }

  const category = categories.find(({ id }) => id === categoryId);
  const nameOf = (id: string) => categories.find((item) => item.id === id);
  const spentOn = data.by_category.filter(({ spent }) => spent > 0);
  const cameBack = data.by_category.filter(({ spent }) => spent < 0);
  const gross = spentOn.reduce((sum, { spent }) => sum + spent, 0);
  const back = -cameBack.reduce((sum, { spent }) => sum + spent, 0);
  // Days before the first entry say nothing, so they don't pull the average down.
  const known = data.days.filter(({ day }) => day >= data.since!);
  const dayTotal = known.reduce((sum, { spent }) => sum + spent, 0);
  const highest = known.reduce((a, b) => (b.spent > a.spent ? b : a), known[0]);
  const partial = data.since.slice(0, 7) === data.month && !data.since.endsWith("-01");
  const isNow = data.month === thisMonth;
  const change = data.previous === null ? undefined : data.spent - data.previous;
  const lastMonth = monthLabel(addMonths(data.month, -1));

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-lg border border-input">
          <Button
            variant="ghost"
            size="lg"
            aria-label="Previous month"
            disabled={month <= data.since.slice(0, 7)}
            onClick={() => setMonth(addMonths(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <span className="min-w-32 text-center font-medium" aria-live="polite">
            {monthAndYear(`${month}-01`)}
          </span>
          <Button
            variant="ghost"
            size="lg"
            aria-label="Next month"
            disabled={month >= thisMonth}
            onClick={() => setMonth(addMonths(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <div className="min-w-48 flex-1 sm:max-w-64">
          <NativeSelect
            aria-label="Category"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">All categories</option>
            {categories
              .filter(({ kind }) => kind === "expense")
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </NativeSelect>
        </div>
      </div>

      <div
        className={cn("space-y-12 transition-opacity", isPlaceholderData && "opacity-50")}
        aria-busy={isPlaceholderData}
      >
        <section>
          <h2>
            {category ? category.name : "Spent"} in {monthLabel(data.month)}
          </h2>
          <p className="mt-1 text-5xl font-semibold tracking-tight">{money(data.spent)}</p>
          <div className="mt-2 max-w-prose space-y-1 text-muted-foreground">
            {partial && <p>Counted from {shortDate(data.since)}, your first entry.</p>}
            {!category && back > 0 && (
              <p>
                That is {money(gross)} spent, less {money(back)} that came back in{" "}
                {cameBack.map(({ category_id }) => nameOf(category_id)?.name).join(" and ")}.
              </p>
            )}
            {change !== undefined && (
              <p>
                {change === 0
                  ? `The same as ${lastMonth}`
                  : `${money(Math.abs(change))} ${change > 0 ? "more" : "less"} than ${lastMonth}`}
                {isNow && " by this day"}.
              </p>
            )}
          </div>
        </section>

        {user?.ai_on && !category && data.spent > 0 && (
          <MonthReview
            month={data.month}
            figures={JSON.stringify([data.by_category, data.previous])}
            isNow={isNow}
            categoryName={(id) => nameOf(id)?.name}
          />
        )}

        {data.paid_back.length > 0 && !category && (
          <Section
            title="Check these"
            hint="More money came back in these categories than you spent on them, which often means a wrong category. If one was a gift or help from family, open it and choose an income category instead."
          >
            <div className="rounded-2xl border bg-card px-4 py-1">
              {data.paid_back.map((entry) => (
                <EntryRow key={entry.id} entry={entry} />
              ))}
            </div>
          </Section>
        )}

        {dayTotal > 0 && (
          <Section
            title="Day by day"
            hint={
              category
                ? `${category.name} only.`
                : "Everyday spending, without rent, bills and EMIs."
            }
          >
            <Columns
              label="Spending day by day"
              heading="Day"
              resting={`About ${money(whole(dayTotal / known.length))} a day. Most on ${shortDate(highest.day)}, ${money(highest.spent)}.`}
              columns={data.days.map(({ day, spent }) => ({
                key: day,
                tick: Number(day.slice(8)) % 7 === 1 ? String(Number(day.slice(8))) : undefined,
                name: dayLabel(day, today),
                value: spent,
              }))}
            />
          </Section>
        )}

        {!category && spentOn.length > 0 && (
          <Section title="By category" hint="Tap one to see only that.">
            <ul>
              {spentOn.map(({ category_id, spent }) => (
                <li key={category_id}>
                  <button
                    type="button"
                    className={rowButton}
                    onClick={() => {
                      setCategoryId(category_id);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    <Bar
                      name={
                        <>
                          {createElement(categoryIcon(nameOf(category_id)?.key), {
                            className: "size-4 shrink-0 text-muted-foreground",
                            "aria-hidden": true,
                          })}
                          {nameOf(category_id)?.name}
                        </>
                      }
                      amount={money(spent)}
                      share={spent / spentOn[0].spent}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {data.places.length > 0 && (
          <Section
            title="Where it went"
            hint="Tap a name that is only a code to call it something you'll know."
          >
            <ul>
              {data.places.map(({ note, spent, times }) => {
                const name = placeNames.find((item) => item.note === note)?.name;
                return (
                  <li key={note}>
                    <button
                      type="button"
                      className={rowButton}
                      onClick={() => naming.show({ note, name: name ?? "" })}
                    >
                      <Bar
                        name={
                          <>
                            <span className="min-w-0 break-words">{name ?? note}</span>
                            <Pencil
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-label="Rename"
                            />
                          </>
                        }
                        detail={
                          times > 1
                            ? `${times} times, about ${money(whole(spent / times))} each`
                            : "Once"
                        }
                        amount={money(spent)}
                        share={spent / data.places[0].spent}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}

        {data.months.length > 1 && (
          <Section title="Month by month" hint={category && `${category.name} only.`}>
            <Columns
              label="Spending month by month"
              heading="Month"
              resting={
                data.since.endsWith("-01")
                  ? "Slide across to read a month."
                  : `${monthLabel(data.since.slice(0, 7))} is only from ${shortDate(data.since)}.`
              }
              columns={data.months.map((item) => ({
                key: item.month,
                tick: monthLabel(item.month).slice(0, 3),
                name:
                  monthAndYear(`${item.month}-01`) + (item.month === thisMonth ? " so far" : ""),
                value: item.spent,
              }))}
            />
          </Section>
        )}

        {dayTotal === 0 && spentOn.length === 0 && (
          <p className="text-muted-foreground">Nothing spent here this month.</p>
        )}
      </div>

      <Sheet open={naming.open} onClose={naming.close} title="Name this place">
        {naming.item && (
          <PlaceForm
            key={naming.key}
            note={naming.item.note}
            name={naming.item.name}
            onDone={naming.close}
          />
        )}
      </Sheet>
    </div>
  );
}
