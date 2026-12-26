"use client";

import type { Budget, CardBill, Commitment, CommitmentKind, Limit } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Plus, Wallet } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { AllowanceCard } from "@/components/allowance";
import { CardBillList, DueList, useCardBills, useDues } from "@/components/dues";
import { EmptyState } from "@/components/empty-state";
import { NumberField } from "@/components/form";
import { LimitMeter } from "@/components/limit-meter";
import { WhatYouOwe } from "@/components/owed";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { useSheet } from "@/hooks/use-sheet";
import { api, unwrap } from "@/lib/api";
import { monthAndYear, shortDate } from "@/lib/dates";
import { moneyToInput, parseMoney } from "@/lib/money";
import {
  accountsQuery,
  budgetQuery,
  cardLoansQuery,
  commitmentsQuery,
  peopleQuery,
} from "@/lib/queries";
import { CardBillForm, CardsWithoutBill } from "./card-bill";
import { CardLoans } from "./card-loans";
import { CommitmentForm } from "./commitment-form";
import { LimitForm } from "./limit-form";

function Section({
  title,
  hint,
  add,
  children,
}: {
  title: string;
  hint?: string;
  add?: { label: string; onClick: () => void; main?: boolean };
  children?: ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {add && (
          <Button size="lg" variant={add.main ? "default" : "outline"} onClick={add.onClick}>
            <Plus aria-hidden />
            {add.label}
          </Button>
        )}
      </div>
      {hint && <p className="max-w-prose text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}

const REPEATS = {
  1: "monthly",
  2: "every 2 months",
  3: "every 3 months",
  6: "every 6 months",
  12: "yearly",
};

function CommitmentRow({ item, onEdit }: { item: Commitment; onEdit: () => void }) {
  const { money } = useMoney();
  const details = [
    item.next_due_on ? `Next ${shortDate(item.next_due_on)}` : "All paid",
    item.kind === "emi" && item.ends_on
      ? `${item.installments_left} left, ends ${monthAndYear(item.ends_on)}`
      : REPEATS[item.every_months],
  ];
  return (
    <li>
      <button
        type="button"
        onClick={onEdit}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{item.name}</span>
          <span className="block text-sm text-muted-foreground">{details.join(" · ")}</span>
          {item.loan && item.loan.outstanding > 0 && (
            <span className="mt-1 block text-sm text-muted-foreground tabular-nums">
              {money(item.loan.outstanding)} still owed. Next EMI is{" "}
              {money(item.loan.next_interest)} interest and {money(item.loan.next_principal)} loan.{" "}
              {money(item.loan.interest_left)} interest to go.
            </span>
          )}
        </span>
        <span className="font-medium tabular-nums">{money(item.amount)}</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
}

function PendingChange({ limit }: { limit: Limit }) {
  const { money } = useMoney();
  const cancel = useLedgerMutation(
    () =>
      unwrap(
        api.DELETE("/api/v1/limits/{category_id}/pending", {
          params: { path: { category_id: limit.category_id } },
        }),
      ),
    { done: "Budget kept as it is" },
  );
  if (!limit.pending) return null;
  const when = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <div className="flex flex-wrap items-center gap-x-3 rounded-xl bg-secondary px-4 py-2 text-sm">
      <p className="flex-1">
        {limit.pending.amount === null
          ? "Will be removed"
          : `Rises to ${money(limit.pending.amount)}`}{" "}
        on {when.format(new Date(limit.pending.effective_at))}. You wrote: “{limit.pending.reason}”
      </p>
      <Button variant="ghost" size="lg" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
        Cancel it
      </Button>
    </div>
  );
}

function BufferForm({ budget }: { budget: Budget }) {
  const { currency } = useMoney();
  const saved = moneyToInput(budget.allowance.buffer, currency);
  const [text, setText] = useState(saved);
  const buffer = parseMoney(text || "0", currency);
  const save = useLedgerMutation(
    (value: number) =>
      unwrap(
        api.PUT("/api/v1/budget/settings", {
          body: { buffer: value, round_up_to: budget.round_up_to },
        }),
      ),
    { done: "Buffer saved" },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (buffer !== null && buffer >= 0) save.mutate(buffer);
  };
  return (
    <form onSubmit={submit} className="mt-4 flex max-w-sm items-end gap-3">
      <div className="flex-1">
        <NumberField id="buffer" label="Always keep" value={text} onValue={setText} />
      </div>
      <Button
        type="submit"
        size="lg"
        disabled={buffer === null || buffer < 0 || text === saved || save.isPending}
      >
        {save.isPending ? "Saving…" : "Save"}
      </Button>
      {save.error && (
        <p role="alert" className="text-destructive">
          {save.error.message}
        </p>
      )}
    </form>
  );
}

export function BudgetPlan() {
  const accountList = useQuery(accountsQuery);
  const budgetNow = useQuery(budgetQuery);
  const planned = useQuery(commitmentsQuery);
  const loans = useQuery(cardLoansQuery);
  const people = useQuery(peopleQuery);
  const accounts = accountList.data;
  const budget = budgetNow.data;
  const commitments = planned.data ?? [];
  const cardLoans = loans.data ?? [];
  const dues = useDues();
  const cardBills = useCardBills();
  const plan = useSheet<{ kind: CommitmentKind; commitment?: Commitment }>();
  const limitSheet = useSheet<Limit>();
  const cardBill = useSheet<{ accountId: string; bill?: CardBill }>();
  const unbilled = (accounts ?? []).filter(
    ({ id, kind, balance, archived }) =>
      kind === "card" &&
      !archived &&
      balance < 0 &&
      !cardBills.some(({ account_id }) => account_id === id),
  );
  const billedCard = accounts?.find(({ id }) => id === cardBill.item?.accountId);

  if (accounts?.length === 0) {
    return (
      <div className="space-y-5">
        <EmptyState icon={Wallet} title="Add an account first">
          A budget is worked out from what you really have, so it starts with your bank balance.
        </EmptyState>
        <Button size="lg" asChild>
          <Link href="/accounts">Add an account</Link>
        </Button>
      </div>
    );
  }
  // Shown all at once: a part arriving late would push buttons away from under a finger.
  const parts = [accountList, budgetNow, planned, loans, people];
  if (!budget || parts.some(({ data }) => !data)) {
    const error = parts.find(({ data, error }) => !data && error)?.error;
    return error ? (
      <p role="alert">{error.message}</p>
    ) : (
      <Skeleton className="h-40 w-full rounded-2xl" />
    );
  }

  const list = (items: Commitment[]) =>
    items.length > 0 && (
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {items.map((item) => (
          <CommitmentRow
            key={item.id}
            item={item}
            onEdit={() => plan.show({ kind: item.kind, commitment: item })}
          />
        ))}
      </ul>
    );
  const active = commitments.filter((item) => !item.archived);
  const incomes = active.filter(({ kind }) => kind === "income");
  const bills = active.filter(({ kind }) => kind === "bill");
  const emis = active.filter(({ kind }) => kind === "emi");
  const stopped = commitments.filter((item) => item.archived);
  const kind = plan.item?.kind ?? "bill";
  const planTitle = plan.item?.commitment
    ? plan.item.commitment.name
    : { income: "Add income", bill: "Add a bill", emi: "Add an EMI or loan" }[kind];

  return (
    <div className="space-y-12">
      <AllowanceCard />
      <WhatYouOwe />
      <Section
        title="Monthly budgets"
        add={{ label: "Add budget", onClick: () => limitSheet.show(), main: true }}
        hint={
          budget.limits.length
            ? undefined
            : "Cap what you spend on takeout, tea and snacks, or groceries. You're warned at 70% and 90%, and before you go over."
        }
      >
        <ul className="space-y-3">
          {budget.limits.map((limit) => (
            <li key={limit.category_id} className="space-y-2">
              <button
                type="button"
                onClick={() => limitSheet.show(limit)}
                className="-mx-3 block w-[calc(100%+1.5rem)] rounded-xl px-3 py-2 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <LimitMeter limit={limit} />
              </button>
              <PendingChange limit={limit} />
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title="Income"
        add={{ label: "Add income", onClick: () => plan.show({ kind: "income" }) }}
        hint={
          incomes.length
            ? undefined
            : "Your next payday tells the budget how long the money must last."
        }
      >
        {list(incomes)}
      </Section>
      <Section
        title="Bills"
        add={{ label: "Add a bill", onClick: () => plan.show({ kind: "bill" }) }}
        hint={
          bills.length
            ? undefined
            : "Rent, electricity, phone, subscriptions. Held back until paid."
        }
      >
        {list(bills)}
      </Section>
      <Section
        title="EMIs and loans"
        add={{ label: "Add an EMI", onClick: () => plan.show({ kind: "emi" }) }}
        hint={
          emis.length || cardLoans.length
            ? undefined
            : "See when each one ends and how much of it is interest."
        }
      >
        {list(emis)}
        <CardLoans />
      </Section>
      {dues.length + cardBills.length + unbilled.length > 0 && (
        <Section title="Coming up">
          <CardBillList
            bills={cardBills}
            onEdit={(bill) => cardBill.show({ accountId: bill.account_id, bill })}
          />
          <CardsWithoutBill cards={unbilled} onAdd={(accountId) => cardBill.show({ accountId })} />
          <DueList dues={dues} canSkip />
        </Section>
      )}
      <Section title="Safety buffer" hint="Money the budget never offers you, for surprises.">
        <BufferForm key={budget.allowance.buffer} budget={budget} />
      </Section>
      {stopped.length > 0 && (
        <Section title="Stopped">
          <div className="opacity-70">{list(stopped)}</div>
        </Section>
      )}

      <Sheet
        open={cardBill.open}
        onClose={cardBill.close}
        title={billedCard ? `${billedCard.name} bill` : "Card bill"}
      >
        {billedCard && (
          <CardBillForm
            key={cardBill.key}
            card={billedCard}
            bill={cardBill.item?.bill}
            onDone={cardBill.close}
          />
        )}
      </Sheet>
      <Sheet open={plan.open} onClose={plan.close} title={planTitle}>
        <CommitmentForm
          key={plan.key}
          kind={kind}
          commitment={plan.item?.commitment}
          onDone={plan.close}
        />
      </Sheet>
      <Sheet
        open={limitSheet.open}
        onClose={limitSheet.close}
        title={limitSheet.item ? "Change budget" : "Add a budget"}
      >
        <LimitForm key={limitSheet.key} limit={limitSheet.item} onDone={limitSheet.close} />
      </Sheet>
    </div>
  );
}
