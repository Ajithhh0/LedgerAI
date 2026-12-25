"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Choice } from "@/components/choice";
import type { EntryTarget } from "@/components/entry-sheet";
import { FormActions, NumberField, TextField } from "@/components/form";
import { accountIcons } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useMoney } from "@/hooks/use-money";
import { LAST_ACCOUNT, useSaveEntry } from "@/hooks/use-save-entry";
import { todayIn } from "@/lib/dates";
import { moneyToInput, parseMoney } from "@/lib/money";
import { accountsQuery, meQuery, peopleQuery } from "@/lib/queries";

/** Money that changed hands with one person: paying back, being paid back, or lending. */
export function SettleForm({
  target,
  personId,
  onDone,
}: {
  target?: EntryTarget;
  personId: string;
  onDone: () => void;
}) {
  const { data: user } = useQuery(meQuery);
  const { data: accounts = [] } = useQuery(accountsQuery);
  const { data: people = [] } = useQuery(peopleQuery);
  const { currency, money } = useMoney();
  const { save, remove } = useSaveEntry(target, onDone);
  const person = people.find(({ id }) => id === personId);
  const balance = person?.balance ?? 0;
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  const entry = target?.entry;

  const [id] = useState(() => crypto.randomUUID());
  const [direction, setDirection] = useState<"received" | "paid">(
    entry
      ? entry.account_id === personId
        ? "received"
        : "paid"
      : balance > 0
        ? "received"
        : "paid",
  );
  const [amountText, setAmountText] = useState(
    entry || balance ? moneyToInput(entry?.amount ?? Math.abs(balance), currency) : "",
  );
  const [chosenAccount, setAccountId] = useState(() =>
    entry
      ? entry.account_id === personId
        ? entry.to_account_id
        : entry.account_id
      : localStorage.getItem(LAST_ACCOUNT),
  );
  const [date, setDate] = useState(entry?.occurred_on ?? today);
  const [note, setNote] = useState(entry?.note ?? "");
  const [problem, setProblem] = useState<string>();

  const usable = accounts.filter(({ id, archived }) => !archived || id === chosenAccount);
  const accountId = (usable.find(({ id }) => id === chosenAccount) ?? usable[0])?.id;
  const name = person?.name ?? "them";
  const amount = parseMoney(amountText, currency);
  const effect = (kind: typeof direction, value: number) => (kind === "paid" ? value : -value);
  const before = entry
    ? balance - effect(entry.account_id === personId ? "received" : "paid", entry.amount)
    : balance;
  const after = before + effect(direction, amount ?? 0);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong =
      !amount || amount < 0 ? "Enter an amount." : !accountId ? "Add an account first." : undefined;
    setProblem(wrong);
    if (wrong || !amount || !accountId) return;
    const [from, to] = direction === "paid" ? [accountId, personId] : [personId, accountId];
    save.mutate({
      id,
      kind: "transfer",
      amount,
      occurred_on: date,
      note: note.trim(),
      account_id: from,
      to_account_id: to,
      shares: [],
    });
  };
  const busy = save.isPending || remove.isPending;

  return (
    <form onSubmit={submit} className="space-y-6">
      <Choice
        label="What happened"
        options={[
          { value: "paid", label: `You paid ${name}` },
          { value: "received", label: `${name} paid you` },
        ]}
        value={direction}
        onChange={setDirection}
      />
      <NumberField
        id="settle-amount"
        label="Amount"
        value={amountText}
        onValue={setAmountText}
        hint={
          after > 0
            ? `After this, ${name} owes you ${money(after)}.`
            : after < 0
              ? `After this, you owe ${name} ${money(-after)}.`
              : "After this, you're settled up."
        }
      />
      <Choice
        label={direction === "paid" ? "Paid from" : "Received in"}
        options={usable.map(({ id, name, kind }) => ({
          value: id,
          label: name,
          icon: accountIcons[kind],
        }))}
        value={accountId}
        onChange={setAccountId}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          id="settle-date"
          type="date"
          label="Date"
          value={date}
          max={today}
          onValue={setDate}
          required
        />
        <TextField
          id="settle-note"
          label="Note (optional)"
          value={note}
          maxLength={200}
          onValue={setNote}
        />
      </div>
      <FormActions error={problem ?? save.error?.message ?? remove.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        {target && (
          <Button
            type="button"
            variant="destructive"
            size="lg"
            onClick={() => remove.mutate()}
            disabled={busy}
          >
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
        )}
      </FormActions>
    </form>
  );
}
