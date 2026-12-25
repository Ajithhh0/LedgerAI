"use client";

import type { ScannedBill } from "@budget/api-client";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AddPerson } from "@/components/add-person";
import { CheckRow, Choice, MultiChoice } from "@/components/choice";
import type { EntryTarget } from "@/components/entry-sheet";
import { FormActions, NumberField, TextField } from "@/components/form";
import { accountIcons, categoryIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMoney } from "@/hooks/use-money";
import { LAST_ACCOUNT, useSaveEntry } from "@/hooks/use-save-entry";
import { daysBetween, shortDate, todayIn } from "@/lib/dates";
import { moneyToInput, parseMoney } from "@/lib/money";
import {
  accountsQuery,
  categoriesQuery,
  meQuery,
  peopleQuery,
  transactionsQuery,
} from "@/lib/queries";
import { allocate, isShared, ownPart, splitByItem } from "@/lib/split";

const ME = "me";
const WAYS = [
  { value: "equal", label: "Equally" },
  { value: "item", label: "By item" },
  { value: "exact", label: "Exact amounts" },
] as const;

interface ItemRow {
  key: string;
  name: string;
  amountText: string;
  who: string[];
}

/** A bill shared with others, whoever paid it. */
export function SplitForm({
  target,
  bill,
  onDone,
}: {
  target?: EntryTarget;
  bill?: ScannedBill;
  onDone: () => void;
}) {
  const { data: user } = useQuery(meQuery);
  const { data: accounts = [] } = useQuery(accountsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: people = [] } = useQuery(peopleQuery);
  const { data: activity } = useInfiniteQuery(transactionsQuery);
  const { currency, money } = useMoney();
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");

  const entry = target?.entry;
  const wasShared = !!entry && isShared(entry, people);
  const [id] = useState(() => crypto.randomUUID());
  const [note, setNote] = useState(entry?.note ?? bill?.shop ?? "");
  const [totalText, setTotalText] = useState(() => {
    const total = entry?.amount ?? bill?.total;
    return total ? moneyToInput(total, currency) : "";
  });
  const [date, setDate] = useState(entry?.occurred_on ?? bill?.billed_on ?? today);
  const [categoryId, setCategoryId] = useState(entry?.category_id ?? undefined);
  const [payer, setPayer] = useState(() =>
    people.some((person) => person.id === entry?.account_id) ? entry!.account_id : ME,
  );
  const [chosenAccount, setAccountId] = useState(
    () => entry?.account_id ?? localStorage.getItem(LAST_ACCOUNT) ?? undefined,
  );
  const [chosen, setChosen] = useState<string[]>(() => {
    if (!wasShared || !entry) return [ME];
    const others = (entry.shares ?? []).map(({ person_id }) => person_id);
    return ownPart(entry) > 0 ? [ME, ...others] : others;
  });
  const [way, setWay] = useState<(typeof WAYS)[number]["value"]>(
    wasShared ? "exact" : bill?.items.length ? "item" : "equal",
  );
  const [items, setItems] = useState<ItemRow[]>(() =>
    (bill?.items ?? []).map((item) => ({
      key: crypto.randomUUID(),
      name: item.name,
      amountText: moneyToInput(item.amount, currency),
      who: [],
    })),
  );
  const [exact, setExact] = useState<Record<string, string>>(() =>
    entry && wasShared
      ? Object.fromEntries([
          [ME, moneyToInput(ownPart(entry), currency)],
          ...(entry.shares ?? []).map((share) => [
            share.person_id,
            moneyToInput(share.amount, currency),
          ]),
        ])
      : {},
  );
  const [separate, setSeparate] = useState(false);
  const [problem, setProblem] = useState<string>();

  const nameOf = (id: string) =>
    id === ME ? "You" : (people.find((person) => person.id === id)?.name ?? "Someone");
  const listed = people.filter(
    ({ id, archived }) => !archived || chosen.includes(id) || id === payer,
  );
  const everyone = [ME, ...listed.map(({ id }) => id)].filter((id) => chosen.includes(id));

  const itemAmounts = items.map(({ amountText }) => parseMoney(amountText || "0", currency));
  const itemTotal = itemAmounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0);
  // Items typed in by hand need no separate total.
  const total = totalText || way !== "item" ? parseMoney(totalText, currency) : itemTotal;
  const extra = (total ?? 0) - itemTotal;
  const typed = everyone.map((id) => parseMoney(exact[id] || "0", currency) ?? 0);
  const typedTotal = typed.reduce((sum, amount) => sum + amount, 0);
  const parts =
    way === "exact"
      ? typed
      : way === "equal"
        ? allocate(
            total ?? 0,
            everyone.map(() => 1),
          )
        : splitByItem(
            total ?? 0,
            items.map(({ who }, index) => ({
              amount: Math.max(0, itemAmounts[index] ?? 0),
              // People who were taken off the bill since no longer count.
              who: who.filter((id) => everyone.includes(id)),
            })),
            everyone,
          );
  const own = parts[everyone.indexOf(ME)] ?? 0;

  // Usually the payment is already here, from the bank's statement. Splitting that one
  // avoids counting the same dinner twice.
  const twin =
    !target && payer === ME && total
      ? activity?.pages
          .flatMap((page) => page.items)
          .find(
            (item) =>
              item.kind === "expense" &&
              item.amount === total &&
              !isShared(item, people) &&
              Math.abs(daysBetween(item.occurred_on, date)) <= 3,
          )
      : undefined;
  const joined = separate ? undefined : twin;
  const source = target ?? (joined && { entry: joined as EntryTarget["entry"] });
  const { save, remove } = useSaveEntry(source, onDone);

  const usable = accounts.filter(({ id, archived }) => !archived || id === chosenAccount);
  const accountId = (usable.find(({ id }) => id === chosenAccount) ?? usable[0])?.id;
  const expenses = categories.filter(({ kind }) => kind === "expense");
  // Nothing of one's own was spent, so no category matters, but one is still sent.
  const category = categoryId ?? joined?.category_id ?? (own ? undefined : expenses[0]?.id);

  if (!accounts.length) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">
          Add your bank account, card or cash first, so there is something to pay from.
        </p>
        <Button size="lg" asChild>
          <Link href="/accounts" onClick={onDone}>
            Add an account
          </Link>
        </Button>
      </div>
    );
  }

  const toggle = (person: string) => {
    setChosen((now) =>
      now.includes(person) ? now.filter((id) => id !== person) : [...now, person],
    );
    setProblem(undefined);
  };
  const pay = (person: string) => {
    setPayer(person);
    // Whoever paid was almost surely there too.
    setChosen((now) => (now.includes(person) ? now : [...now, person]));
  };
  const change = (key: string, update: Partial<ItemRow>) =>
    setItems((now) => now.map((item) => (item.key === key ? { ...item, ...update } : item)));
  const had = (item: ItemRow, person: string) => {
    const who = item.who.includes(person)
      ? item.who.filter((id) => id !== person)
      : [...item.who, person];
    change(item.key, { who: everyone.every((id) => who.includes(id)) ? [] : who });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const paidByMe = payer === ME;
    const wrong = !total
      ? "Enter the bill's total."
      : total < 0
        ? "The total can't be below zero."
        : paidByMe && !everyone.some((id) => id !== ME)
          ? "Choose who shared it with you."
          : way === "item" && itemTotal <= 0
            ? "Add what was on the bill, with prices."
            : way === "item" && itemAmounts.some((amount) => amount === null || amount < 0)
              ? "One of the prices isn't a number."
              : way === "exact" && typedTotal !== total
                ? `The amounts come to ${money(typedTotal)}, not ${money(total)}.`
                : !paidByMe && !own
                  ? "Your part is nothing, so there's nothing to record."
                  : !category
                    ? "Choose a category."
                    : undefined;
    setProblem(wrong);
    if (wrong || !total || !category || !accountId) return;
    const shares = everyone
      .map((person_id, index) => ({ person_id, amount: parts[index] }))
      .filter(({ person_id, amount }) => person_id !== ME && amount > 0);
    save.mutate({
      id,
      kind: "expense",
      // When someone else paid, only what you owe them is yours to record.
      amount: paidByMe ? total : own,
      occurred_on: joined?.occurred_on ?? date,
      note: note.trim() || (joined?.note ?? ""),
      account_id: paidByMe ? (joined?.account_id ?? accountId) : payer,
      category_id: category,
      commitment_id: paidByMe ? (source?.entry.commitment_id ?? null) : null,
      due_on: paidByMe ? (source?.entry.due_on ?? null) : null,
      shares: paidByMe ? shares : [],
    });
  };
  const busy = save.isPending || remove.isPending;

  return (
    <form onSubmit={submit} className="space-y-6">
      {bill && (
        <p
          role="status"
          className={
            bill.adds_up
              ? "rounded-xl bg-secondary px-4 py-3 text-secondary-foreground"
              : "rounded-xl bg-warning/15 px-4 py-3 font-medium"
          }
        >
          {bill.adds_up
            ? "The items read add up to the total on the bill."
            : "The items read don't add up to the bill's total. Check the prices below."}
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField
          id="bill-total"
          label="Total"
          value={totalText}
          onValue={setTotalText}
          placeholder={way === "item" && itemTotal ? moneyToInput(itemTotal, currency) : "0"}
        />
        <TextField
          id="bill-note"
          label="What was it?"
          placeholder="Dinner"
          value={note}
          maxLength={200}
          onValue={setNote}
        />
      </div>
      <div className="space-y-3">
        <MultiChoice
          label="Who shared it"
          options={[
            { value: ME, label: "You" },
            ...listed.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          values={chosen}
          onToggle={toggle}
        />
        <AddPerson onAdded={(id) => setChosen((now) => [...now, id])} />
      </div>
      <Choice
        label="Who paid"
        options={[
          { value: ME, label: "You" },
          ...listed.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={payer}
        onChange={pay}
      />
      {joined && (
        <CheckRow checked onChange={() => setSeparate(true)}>
          Split the {money(joined.amount)} {joined.note && `to ${joined.note} `}you already have on{" "}
          {shortDate(joined.occurred_on)}, instead of adding it again
        </CheckRow>
      )}
      {twin && separate && (
        <CheckRow checked={false} onChange={() => setSeparate(false)}>
          Split the {money(twin.amount)} you already have on {shortDate(twin.occurred_on)}, instead
          of adding it again
        </CheckRow>
      )}
      {payer === ME && !joined && (
        <Choice
          label="Paid from"
          options={usable.map(({ id, name, kind }) => ({
            value: id,
            label: name,
            icon: accountIcons[kind],
          }))}
          value={accountId}
          onChange={setAccountId}
        />
      )}

      <Choice label="Split it" options={[...WAYS]} value={way} onChange={setWay} />
      {way === "item" && (
        <div>
          <p className="text-sm text-muted-foreground">
            Tap who had each one. Nobody picked means everyone shared it.
          </p>
          <ul className="divide-y">
            {items.map((item, index) => (
              <li key={item.key} className="space-y-3 py-4">
                <div className="flex gap-2">
                  <Input
                    aria-label={`Item ${index + 1}`}
                    placeholder="Item"
                    value={item.name}
                    maxLength={60}
                    onChange={(event) => change(item.key, { name: event.target.value })}
                  />
                  <Input
                    aria-label={`Price of ${item.name || `item ${index + 1}`}`}
                    placeholder="0"
                    inputMode="decimal"
                    autoComplete="off"
                    value={item.amountText}
                    onChange={(event) => change(item.key, { amountText: event.target.value })}
                    className="w-28 shrink-0 text-right tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${item.name || `item ${index + 1}`}`}
                    onClick={() => setItems((now) => now.filter(({ key }) => key !== item.key))}
                    className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
                {everyone.length > 1 && (
                  <MultiChoice
                    label={`Who had ${item.name || `item ${index + 1}`}`}
                    hideLabel
                    options={everyone.map((id) => ({ value: id, label: nameOf(id) }))}
                    values={item.who.filter((id) => everyone.includes(id))}
                    onToggle={(person) => had(item, person)}
                  />
                )}
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() =>
              setItems((now) => [
                ...now,
                { key: crypto.randomUUID(), name: "", amountText: "", who: [] },
              ])
            }
          >
            <Plus aria-hidden />
            Add item
          </Button>
          {itemTotal > 0 && extra !== 0 && (
            <p className="mt-3 text-muted-foreground tabular-nums">
              {extra > 0
                ? `${money(extra)} of tax and charges is shared by what each person had.`
                : `${money(-extra)} of discount is shared by what each person had.`}
            </p>
          )}
        </div>
      )}
      {way === "exact" && (
        <div className="grid gap-4 sm:grid-cols-2">
          {everyone.map((id) => (
            <NumberField
              key={id}
              id={`part-${id}`}
              label={nameOf(id)}
              value={exact[id] ?? ""}
              onValue={(value) => setExact((now) => ({ ...now, [id]: value }))}
            />
          ))}
        </div>
      )}
      {!!total && everyone.length > 0 && (
        <section className="rounded-2xl border bg-card p-4" aria-label="Each person's part">
          <dl className="space-y-1.5 tabular-nums">
            {everyone.map((id, index) => (
              <div key={id} className="flex justify-between gap-4">
                <dt>{nameOf(id)}</dt>
                <dd className="font-medium">{money(parts[index])}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-sm text-muted-foreground">
            {payer === ME
              ? "Only your part counts as spending."
              : `You'll owe ${nameOf(payer)} ${money(own)}.`}
          </p>
        </section>
      )}

      <Choice
        label="Category"
        options={expenses.map(({ id, name, key }) => ({
          value: id,
          label: name,
          icon: categoryIcon(key),
        }))}
        value={categoryId ?? joined?.category_id ?? undefined}
        onChange={setCategoryId}
      />
      {!joined && (
        <TextField
          id="bill-date"
          type="date"
          label="Date"
          value={date}
          max={today}
          onValue={setDate}
          required
        />
      )}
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
