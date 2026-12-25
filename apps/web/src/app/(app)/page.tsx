"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight, Wallet } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { AllowanceCard } from "@/components/allowance";
import { CardBillList, DueList, useCardBills, useDues } from "@/components/dues";
import { EmptyState } from "@/components/empty-state";
import { EntryRow, QueuedRows } from "@/components/entry-row";
import { AddEntryButton } from "@/components/entry-sheet";
import { categoryIcon } from "@/components/icons";
import { LimitMeter } from "@/components/limit-meter";
import { Page } from "@/components/page";
import { OwedLine } from "@/components/owed";
import { StreakLine } from "@/components/streak";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { useMoney } from "@/hooks/use-money";
import { cn } from "@/lib/utils";
import { addDays, monthLabel, todayIn } from "@/lib/dates";
import {
  accountsQuery,
  budgetQuery,
  categoriesQuery,
  meQuery,
  summaryQuery,
  transactionsQuery,
} from "@/lib/queries";

const sectionLink =
  "flex min-h-11 items-center text-base text-primary underline-offset-4 hover:underline";

function LimitWarnings() {
  const { data: budget } = useQuery(budgetQuery);
  const pressing = budget?.limits.filter(({ level }) => level !== "ok") ?? [];
  if (!pressing.length) return null;
  return (
    <section>
      <h2 className="mb-3 flex items-center justify-between text-lg font-medium">
        Watch these
        <Link href="/budget" className={sectionLink}>
          All budgets
        </Link>
      </h2>
      <ul className="space-y-5">
        {pressing.map((limit) => (
          <li key={limit.category_id}>
            <LimitMeter limit={limit} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DueSoon() {
  const { data: user } = useQuery(meQuery);
  const until = addDays(todayIn(user?.timezone ?? "Asia/Kolkata"), 7);
  const dues = useDues(until);
  const cardBills = useCardBills(until);
  if (!dues.length && !cardBills.length) return null;
  return (
    <section>
      <h2 className="flex items-center justify-between text-lg font-medium">
        Due this week
        <Link href="/budget" className={sectionLink}>
          All
        </Link>
      </h2>
      <CardBillList bills={cardBills} />
      <DueList dues={dues} />
    </section>
  );
}

function Balances() {
  const { data: accounts = [] } = useQuery(accountsQuery);
  const { money } = useMoney();
  const total = (isCard: boolean) =>
    accounts
      .filter((account) => (account.kind === "card") === isCard)
      .reduce((sum, { balance }) => sum + balance, 0);
  const cards = total(true);

  return (
    <section>
      <h2 className="mb-1 flex items-center gap-4 text-lg font-medium">
        Accounts
        <Link href="/accounts" className={sectionLink}>
          Add bank or card
        </Link>
      </h2>
      <Link
        href="/accounts"
        className="group flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-5 py-4 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="flex-1 tabular-nums">
          <span className="font-medium">{money(total(false))}</span> in bank and cash
          {cards < 0 && (
            <>
              , <span className="font-medium">{money(-cards)}</span> owed on cards
            </>
          )}
        </span>
        <ChevronRight
          className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </Link>
    </section>
  );
}

function MonthSpending() {
  const { data: summary } = useQuery(summaryQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { money } = useMoney();
  if (!summary?.by_category.length) return null;
  const largest = summary.by_category[0].amount;

  return (
    <section>
      <h2 className="flex items-baseline justify-between text-lg font-medium">
        Spent in {monthLabel(summary.month)}
        <span className="tabular-nums">{money(summary.spent)}</span>
      </h2>
      <Link href="/spending" className={cn(sectionLink, "mb-2 w-fit")}>
        See charts
      </Link>
      <ul className="space-y-4">
        {summary.by_category.map(({ category_id, amount }) => {
          const category = categories.find(({ id }) => id === category_id);
          const Icon = categoryIcon(category?.key);
          return (
            <li key={category_id}>
              <div className="mb-1.5 flex items-center gap-2">
                <Icon className="size-4 text-muted-foreground" aria-hidden />
                <span className="flex-1">{category?.name}</span>
                <span className="tabular-nums">{money(amount)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <motion.div
                  className="h-full origin-left rounded-full bg-primary"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.max(0, amount / largest) }}
                  transition={{ type: "spring", stiffness: 120, damping: 22 }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Recent() {
  const { data } = useInfiniteQuery(transactionsQuery);
  const queued = useQueued();
  const recent = data?.pages[0]?.items.slice(0, 5) ?? [];
  if (!recent.length && !queued.length) return null;
  return (
    <section>
      <h2 className="mb-2 flex items-center justify-between text-lg font-medium">
        Recent
        <Link href="/activity" className={sectionLink}>
          See all
        </Link>
      </h2>
      <QueuedRows items={queued} />
      {recent.map((entry) => (
        <EntryRow key={entry.id} entry={entry} />
      ))}
    </section>
  );
}

export default function TodayPage() {
  const { data: user } = useQuery(meQuery);
  const { data: accounts } = useQuery(accountsQuery);
  const started = !!accounts?.length;
  return (
    <Page
      title={`Hello, ${user?.display_name ?? ""}`}
      action={started ? <AddEntryButton /> : undefined}
    >
      {accounts && !started && (
        <div className="space-y-5">
          <EmptyState icon={Wallet} title="Start with your accounts">
            Add your bank account, your cards and any cash you keep, with what is in each right now.
          </EmptyState>
          <Button size="lg" asChild>
            <Link href="/accounts">Add an account</Link>
          </Button>
        </div>
      )}
      {started && (
        <div className="space-y-10">
          <div className="space-y-4">
            <AllowanceCard />
            <StreakLine />
          </div>
          <Balances />
          <LimitWarnings />
          <DueSoon />
          <OwedLine />
          <MonthSpending />
          <Recent />
        </div>
      )}
    </Page>
  );
}
