"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight, Wallet } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { EntryRow, QueuedRows } from "@/components/entry-row";
import { categoryIcon } from "@/components/icons";
import { Page } from "@/components/page";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { monthLabel } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  accountsQuery,
  categoriesQuery,
  meQuery,
  summaryQuery,
  transactionsQuery,
} from "@/lib/queries";

function Balances() {
  const { data: user } = useQuery(meQuery);
  const { data: accounts = [] } = useQuery(accountsQuery);
  const money = (minor: number) => formatMoney(minor, user?.currency ?? "INR");
  const total = (isCard: boolean) =>
    accounts
      .filter((account) => (account.kind === "card") === isCard)
      .reduce((sum, { balance }) => sum + balance, 0);
  const held = total(false);
  const cards = total(true);

  return (
    <Link
      href="/accounts"
      className="group block rounded-2xl bg-primary p-6 text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex items-center justify-between">
        After card dues
        <ChevronRight
          className="size-5 transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </span>
      <strong className="mt-1 block text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">
        {money(held + cards)}
      </strong>
      <span className="mt-3 block tabular-nums">
        {money(held)} in bank and cash
        {cards < 0 && `, ${money(-cards)} owed on cards`}
      </span>
    </Link>
  );
}

function MonthSpending() {
  const { data: user } = useQuery(meQuery);
  const { data: summary } = useQuery(summaryQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  if (!summary?.by_category.length) return null;
  const money = (minor: number) => formatMoney(minor, user?.currency ?? "INR");
  const largest = summary.by_category[0].amount;

  return (
    <section>
      <h2 className="mb-4 flex items-baseline justify-between text-lg font-medium">
        Spent in {monthLabel(summary.month)}
        <span className="tabular-nums">{money(summary.spent)}</span>
      </h2>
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
        <Link
          href="/activity"
          className="flex min-h-11 items-center text-base text-primary underline-offset-4 hover:underline"
        >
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
  return (
    <Page title={`Hello, ${user?.display_name ?? ""}`}>
      {accounts?.length === 0 ? (
        <div className="space-y-5">
          <EmptyState icon={Wallet} title="Start with your accounts">
            Add your bank account, your cards and any cash you keep, with what is in each right now.
          </EmptyState>
          <Button size="lg" asChild>
            <Link href="/accounts">Add an account</Link>
          </Button>
        </div>
      ) : (
        accounts && (
          <div className="space-y-10">
            <Balances />
            <MonthSpending />
            <Recent />
          </div>
        )
      )}
    </Page>
  );
}
