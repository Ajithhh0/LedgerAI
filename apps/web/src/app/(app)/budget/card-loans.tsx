"use client";

import type { CardLoan } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState, type FormEvent } from "react";
import { FormActions, TextField } from "@/components/form";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { useSheet } from "@/hooks/use-sheet";
import { api, unwrap } from "@/lib/api";
import { monthAndYear } from "@/lib/dates";
import { accountsQuery, cardLoansQuery } from "@/lib/queries";

/** Statements don't say what an EMI was for, so until it's named, say when it started. */
const nameOf = (loan: CardLoan) =>
  loan.name ?? `${loan.months}-month EMI from ${monthAndYear(loan.booked_on)}`;

function NameForm({ loan, onDone }: { loan: CardLoan; onDone: () => void }) {
  const [name, setName] = useState(loan.name ?? "");
  const save = useLedgerMutation(
    () =>
      unwrap(
        api.PUT("/api/v1/card-loans/{loan_id}", {
          params: { path: { loan_id: loan.id } },
          body: { name },
        }),
      ),
    { done: "Name saved", onDone },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-6">
      <TextField
        id="card-loan-name"
        label="What was it for?"
        value={name}
        onValue={setName}
        placeholder="Headphones"
        hint="The name stays when you import the next statement."
        maxLength={60}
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

/** EMIs read from card statements, by card. */
export function CardLoans() {
  const { money } = useMoney();
  const { data: loans = [] } = useQuery(cardLoansQuery);
  const { data: accounts = [] } = useQuery(accountsQuery);
  const sheet = useSheet<CardLoan>();
  const cards = accounts.filter(({ id }) => loans.some((loan) => loan.account_id === id));

  return (
    <>
      {cards.map((card) => {
        const own = loans.filter((loan) => loan.account_id === card.id);
        return (
          <section key={card.id} className="mt-6">
            <h3 className="font-medium">On {card.name}</h3>
            <p className="mb-3 text-muted-foreground">
              {money(own.reduce((sum, loan) => sum + loan.monthly, 0))} a month. The card&apos;s
              bill already includes it, so it isn&apos;t held back twice.
            </p>
            <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
              {own.map((loan) => (
                <li key={loan.id}>
                  <button
                    type="button"
                    onClick={() => sheet.show(loan)}
                    className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{nameOf(loan)}</span>
                      <span className="block text-sm text-muted-foreground tabular-nums">
                        {loan.left} left, last bill {monthAndYear(loan.last_bill_on)} ·{" "}
                        {money(loan.outstanding)} still owed
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{money(loan.monthly)}</span>
                    <Pencil className="size-4 text-muted-foreground" aria-label="Rename" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <Sheet open={sheet.open} onClose={sheet.close} title="Name this EMI">
        {sheet.item && <NameForm key={sheet.key} loan={sheet.item} onDone={sheet.close} />}
      </Sheet>
    </>
  );
}
