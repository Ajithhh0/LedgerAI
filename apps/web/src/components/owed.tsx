"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMoney } from "@/hooks/use-money";
import { monthAndYear, shortDate } from "@/lib/dates";
import { whatIsOwed, type Debt } from "@/lib/owed";
import {
  accountsQuery,
  budgetQuery,
  cardLoansQuery,
  commitmentsQuery,
  peopleQuery,
} from "@/lib/queries";

function useOwed() {
  const { data: accounts } = useQuery(accountsQuery);
  const { data: commitments } = useQuery(commitmentsQuery);
  const { data: cardLoans } = useQuery(cardLoansQuery);
  const { data: budget } = useQuery(budgetQuery);
  const { data: people } = useQuery(peopleQuery);
  // A total with a part missing would be wrong, so wait for all of them.
  if (!accounts || !commitments || !cardLoans || !budget || !people) return null;
  const owed = whatIsOwed(accounts, commitments, cardLoans, people, budget);
  return owed.total || owed.everyMonth ? { ...owed, allowance: budget.allowance } : null;
}

/** One line for the Today page. */
export function OwedLine() {
  const owed = useOwed();
  const { money } = useMoney();
  if (!owed) return null;
  return (
    <Link
      href="/budget"
      className="group flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-5 py-4 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex-1 tabular-nums">
        You owe <span className="font-medium">{money(owed.total)}</span> in all.{" "}
        <span className="font-medium">{money(owed.everyMonth)}</span> goes to bills and EMIs every
        month.
      </span>
      <ChevronRight
        className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </Link>
  );
}

function Row({ name, detail, amount }: { name: string; detail?: string; amount: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="min-w-0">
        <span className="block break-words">{name}</span>
        {detail && <span className="block text-sm text-muted-foreground">{detail}</span>}
      </dt>
      <dd>{amount}</dd>
    </div>
  );
}

function Total({ title, amount, hint }: { title: string; amount: string; hint?: string }) {
  return (
    <div className="mb-3">
      <h3 className="flex items-baseline justify-between gap-4 font-medium">
        {title}
        <span className="text-xl font-semibold tabular-nums">{amount}</span>
      </h3>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function WhatYouOwe() {
  const owed = useOwed();
  const { money } = useMoney();
  if (!owed) return null;

  const detail = ({ due, left, endsOn, estimated }: Debt) => {
    if (due) return `${money(due.amount)} due by ${shortDate(due.on)}`;
    if (!left) return undefined;
    const emis = `${left} ${left === 1 ? "EMI" : "EMIs"} left`;
    const end = endsOn ? `, last in ${monthAndYear(endsOn)}` : "";
    return `${emis}${end}${estimated ? ", interest included" : ""}`;
  };
  const { allowance, each } = owed;
  const upcoming: [string, number][] = [
    ["Bills and EMIs", allowance.bills],
    ["Cards", allowance.card_dues],
    ["People", allowance.people_dues],
  ];
  const monthly: [string, number][] = [
    ["Bills", each.bills],
    ["EMIs and loans", each.emis],
    ["EMIs on cards", each.cardEmis],
  ];
  const rows = (items: [string, number][]) => (
    <dl className="space-y-2 tabular-nums">
      {items
        .filter(([, amount]) => amount > 0)
        .map(([name, amount]) => (
          <Row key={name} name={name} amount={money(amount)} />
        ))}
    </dl>
  );

  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold tracking-tight">What you owe</h2>
      <div className="divide-y rounded-2xl border bg-card px-5 *:py-5">
        {owed.total > 0 && (
          <div>
            <Total title="Total owed" amount={money(owed.total)} />
            <dl className="space-y-2 tabular-nums">
              {owed.debts.map((debt) => (
                <Row
                  key={debt.id}
                  name={debt.name}
                  detail={detail(debt)}
                  amount={money(debt.amount)}
                />
              ))}
            </dl>
          </div>
        )}
        {owed.beforePayday > 0 && (
          <div>
            <Total
              title={`To pay before ${shortDate(allowance.until)}`}
              amount={money(owed.beforePayday)}
              hint="Already held back from what's safe to spend."
            />
            {rows(upcoming)}
          </div>
        )}
        {owed.everyMonth > 0 && (
          <div>
            <Total title="Goes out every month" amount={money(owed.everyMonth)} />
            {rows(monthly)}
          </div>
        )}
      </div>
    </section>
  );
}
