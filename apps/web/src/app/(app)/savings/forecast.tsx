"use client";

import type { Forecast } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { useMoney } from "@/hooks/use-money";
import { shortDate } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { forecastQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Range = NonNullable<Forecast["a_day"]>;

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export function SavingsForecast() {
  const { data, error } = useQuery(forecastQuery);
  const { money, currency } = useMoney();
  // An estimate to the last rupee would look surer than it is.
  const round = (minor: number, to: number) => {
    const step = to * 10 ** currencyDigits(currency);
    return Math.round(minor / step) * step;
  };
  const about = (minor: number) => money(Math.abs(round(minor, 100)));
  const outcome = (minor: number) => `${about(minor)} ${minor < 0 ? "short" : "left"}`;
  const between = ({ low, high }: Range) =>
    `${outcome(low)} if you spend like your heavier weeks, ${outcome(high)} if like your lighter ones.`;

  if (!data) {
    return error ? (
      <p role="alert">{error.message}</p>
    ) : (
      <Skeleton className="h-64 w-full rounded-2xl" />
    );
  }

  const { at_payday: left, a_day: aDay, before_everyday: before, months } = data;
  const until = shortDate(data.until);
  const end = data.payday_name ? `${data.payday_name} on ${until}` : until;
  if (!left || !aDay) {
    const missing = data.weeks_needed - data.weeks;
    return (
      <section>
        <h2 className="text-xl font-semibold tracking-tight">Forecast</h2>
        <p className="mt-1 max-w-prose text-muted-foreground">
          After {count(missing, "more week")} of entries, this shows how much you&apos;re likely to
          have left at payday. Importing a statement gets you there now.
        </p>
      </section>
    );
  }

  return (
    <section>
      <h2 className="text-xl font-semibold tracking-tight">Forecast</h2>
      <p className="mt-1 max-w-prose text-muted-foreground">
        If you keep spending as you have over the last {data.weeks} weeks.
      </p>

      <div className="mt-4 rounded-2xl border bg-card p-5">
        <h3>Just before {end}</h3>
        <p
          className={cn(
            "mt-1 text-3xl font-semibold tracking-tight tabular-nums",
            left.likely < 0 && "text-destructive",
          )}
        >
          About {outcome(left.likely)}
        </p>
        {outcome(left.low) !== outcome(left.high) && (
          <p className="mt-2 max-w-prose text-muted-foreground">{between(left)}</p>
        )}
        <dl className="mt-4 divide-y border-t tabular-nums">
          <div className="flex justify-between gap-4 py-2.5">
            <dt>After paying everything you owe</dt>
            <dd className="font-medium whitespace-nowrap">
              {before < 0 ? `${money(-before)} short` : money(before)}
            </dd>
          </div>
          <div className="flex justify-between gap-4 py-2.5">
            <dt>
              Everyday spending, about {money(round(aDay.likely, 10))} a day for{" "}
              {count(data.days, "day")}
            </dt>
            <dd className="font-medium whitespace-nowrap">−{about(before - left.likely)}</dd>
          </div>
        </dl>
        <p className="mt-2 max-w-prose font-medium">
          {before < 0
            ? "Spending less won't cover this by itself. It needs money coming in, or something paid later."
            : left.likely < 0
              ? `To make it to payday, keep to ${money(Math.max(0, Math.floor(before / data.days / 10 ** currencyDigits(currency))) * 10 ** currencyDigits(currency))} a day.`
              : "You're on course to make it."}
        </p>
      </div>

      {data.one_offs.length > 0 && (
        <p className="mt-4 max-w-prose text-muted-foreground">
          Left out as one-offs:{" "}
          {data.one_offs
            .map(
              (item) =>
                `${money(item.amount)}${item.note && ` to ${item.note}`} on ${shortDate(item.occurred_on)}`,
            )
            .join(", ")}
          .
        </p>
      )}

      {months.length > 0 ? (
        <>
          <h3 className="mt-8 text-lg font-semibold tracking-tight">The months after</h3>
          <p className="mt-1 max-w-prose text-muted-foreground">
            What each salary leaves once its bills, EMIs and everyday spending are paid. Nothing is
            carried over from the month before.
          </p>
          <ul className="mt-2 divide-y">
            {months.map((month) => (
              <li key={month.starts_on} className="py-3">
                <span className="flex justify-between gap-4">
                  <span className="font-medium">
                    {shortDate(month.starts_on)} to {shortDate(month.until)}
                  </span>
                  {month.left && (
                    <span
                      className={cn(
                        "text-right font-medium tabular-nums",
                        month.left.likely < 0 && "text-destructive",
                      )}
                    >
                      {outcome(month.left.likely)}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground tabular-nums">
                  {money(month.income)} in, {money(month.fixed)} for bills and EMIs
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-4 max-w-prose text-muted-foreground">
          Add your salary under Budget to see the months after it too.
        </p>
      )}
    </section>
  );
}
