"use client";

import type { Account, CardBill, CardBillInput } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { FormActions, NumberField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { moneyToInput, parseMoney } from "@/lib/money";
import { cardLoansQuery, meQuery } from "@/lib/queries";

/** Cards with money owed but no unpaid bill, so the due date isn't known. */
export function CardsWithoutBill({
  cards,
  onAdd,
}: {
  cards: Account[];
  onAdd: (accountId: string) => void;
}) {
  const { money } = useMoney();
  if (!cards.length) return null;
  return (
    <ul className="divide-y">
      {cards.map((card) => (
        <li key={card.id} className="flex min-h-16 items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{card.name}</p>
            <p className="text-sm text-muted-foreground">
              {money(-card.balance)} owed, no unpaid bill added
            </p>
          </div>
          <Button
            variant="outline"
            size="lg"
            aria-label={`Add ${card.name} bill`}
            onClick={() => onAdd(card.id)}
          >
            Add bill
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function CardBillForm({
  card,
  bill,
  onDone,
}: {
  card: Account;
  bill?: CardBill;
  onDone: () => void;
}) {
  const { money, currency } = useMoney();
  const { data: user } = useQuery(meQuery);
  const { data: loans = [] } = useQuery(cardLoansQuery);
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  const onEmi = loans
    .filter(({ account_id }) => account_id === card.id)
    .reduce((sum, { outstanding }) => sum + outstanding, 0);
  const asText = (minor: number) => (minor ? moneyToInput(minor, currency) : "");

  const [total, setTotal] = useState(asText(bill?.total_due ?? 0));
  const [minimum, setMinimum] = useState(asText(bill?.minimum_due ?? 0));
  const [later, setLater] = useState(asText(bill?.later ?? onEmi));
  const [billedOn, setBilledOn] = useState(bill?.statement_on ?? "");
  const [dueOn, setDueOn] = useState(bill?.due_on ?? "");
  const [problem, setProblem] = useState<string>();

  const params = { path: { account_id: card.id } };
  const save = useLedgerMutation(
    (body: CardBillInput) =>
      unwrap(api.PUT("/api/v1/accounts/{account_id}/bill", { params, body })),
    { done: "Bill saved", onDone },
  );
  const remove = useLedgerMutation(
    () => unwrap(api.DELETE("/api/v1/accounts/{account_id}/bill", { params })),
    { done: "Bill removed", onDone },
  );
  const totalDue = parseMoney(total, currency);
  const minimumDue = parseMoney(minimum || "0", currency);
  const laterDue = parseMoney(later || "0", currency);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!totalDue || totalDue < 0) return setProblem("Enter the total due.");
    if (minimumDue === null || minimumDue < 0) return setProblem("Enter the minimum as a number.");
    if (minimumDue > totalDue) return setProblem("The minimum can't be more than the total due.");
    if (laterDue === null || laterDue < 0) return setProblem("Enter the EMI amount as a number.");
    if (dueOn < billedOn) return setProblem("The pay-by date can't be before the bill date.");
    setProblem(undefined);
    save.mutate({
      total_due: totalDue,
      minimum_due: minimumDue,
      later: laterDue,
      statement_on: billedOn,
      due_on: dueOn,
    });
  };
  const owed = Math.max(0, -card.balance);
  const behind = !bill && (totalDue ?? 0) + (laterDue ?? 0) > owed;
  const busy = save.isPending || remove.isPending;

  return (
    <form onSubmit={submit} className="space-y-6">
      <NumberField
        id="total-due"
        label="Total due"
        value={total}
        onValue={setTotal}
        hint="From your bank's app. Use the bill's total, not everything owed on the card."
        required
      />
      <NumberField
        id="minimum-due"
        label="Minimum due (optional)"
        value={minimum}
        onValue={setMinimum}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          id="billed-on"
          type="date"
          label="Bill date"
          value={billedOn}
          onValue={setBilledOn}
          max={today}
          required
        />
        <TextField
          id="pay-by"
          type="date"
          label="Pay by"
          value={dueOn}
          onValue={setDueOn}
          min={billedOn || undefined}
          required
        />
      </div>
      <NumberField
        id="later-due"
        label="On EMI, not in this bill (optional)"
        value={later}
        onValue={setLater}
        hint="What is left on the card's EMIs after this bill. It isn't held back until it's billed."
      />
      {behind && !!totalDue && (
        <p role="status" className="rounded-xl bg-secondary px-4 py-3 text-secondary-foreground">
          The app only has {money(owed)} owed on this card, so it will go by the bill. Correct the
          amount under Accounts if it is out of date.
        </p>
      )}
      <FormActions error={problem ?? save.error?.message ?? remove.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        {bill && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => remove.mutate()}
          >
            Remove
          </Button>
        )}
      </FormActions>
    </form>
  );
}
